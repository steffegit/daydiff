// Reads the Mac's calendars through EventKit and writes them as an iCalendar file that Daydiff's
// calendar-ics reader imports. It only reads events; it never changes a calendar.
//
//   daydiff-calendar status                      prints the access state without asking
//   daydiff-calendar list                        prints the calendars as JSON (asks for access)
//   daydiff-calendar export --out FILE [--days-back N] [--days-ahead N] [--calendars ID,ID]
//
// Exit codes: 0 done, 2 access denied, 3 access restricted, 1 anything else.

import EventKit
import Foundation

let store = EKEventStore()

func fail(_ message: String, code: Int32 = 1) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(code)
}

func statusName(_ status: EKAuthorizationStatus) -> String {
    switch status {
    case .notDetermined: return "not-determined"
    case .restricted: return "restricted"
    case .denied: return "denied"
    case .writeOnly: return "write-only"
    case .fullAccess: return "full-access"
    @unknown default: return "unknown"
    }
}

func requireAccess() {
    let status = EKEventStore.authorizationStatus(for: .event)
    if status == .fullAccess { return }
    if status == .denied || status == .writeOnly { fail("Calendar access was denied. Allow Daydiff in System Settings → Privacy & Security → Calendars.", code: 2) }
    if status == .restricted { fail("Calendar access is restricted on this Mac.", code: 3) }
    let done = DispatchSemaphore(value: 0)
    var granted = false
    var problem: Error?
    store.requestFullAccessToEvents { ok, error in
        granted = ok
        problem = error
        done.signal()
    }
    done.wait()
    if !granted {
        fail(problem?.localizedDescription ?? "Calendar access was denied. Allow Daydiff in System Settings → Privacy & Security → Calendars.", code: 2)
    }
}

func argument(_ name: String, in args: [String]) -> String? {
    guard let index = args.firstIndex(of: name), index + 1 < args.count else { return nil }
    return args[index + 1]
}

// iCalendar text: escape backslash, semicolon, comma and newlines, then fold at 74 bytes.
func escape(_ text: String) -> String {
    text.replacingOccurrences(of: "\\", with: "\\\\")
        .replacingOccurrences(of: ";", with: "\\;")
        .replacingOccurrences(of: ",", with: "\\,")
        .replacingOccurrences(of: "\r\n", with: "\\n")
        .replacingOccurrences(of: "\n", with: "\\n")
}

func fold(_ line: String) -> String {
    var result = ""
    var current = ""
    var bytes = 0
    for character in line {
        let size = String(character).utf8.count
        if bytes + size > 74 {
            result += current + "\r\n "
            current = ""
            bytes = 1
        }
        current.append(character)
        bytes += size
    }
    return result + current
}

let utc: DateFormatter = {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "UTC")
    formatter.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
    return formatter
}()

let day: DateFormatter = {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyyMMdd"
    return formatter
}()

func partstat(_ status: EKParticipantStatus) -> String {
    switch status {
    case .accepted: return "ACCEPTED"
    case .declined: return "DECLINED"
    case .tentative: return "TENTATIVE"
    case .delegated: return "DELEGATED"
    case .completed: return "COMPLETED"
    case .inProcess: return "IN-PROCESS"
    default: return "NEEDS-ACTION"
    }
}

func calendarsJson() -> String {
    let calendars = store.calendars(for: .event).map { calendar -> [String: String] in
        ["id": calendar.calendarIdentifier, "title": calendar.title, "account": calendar.source?.title ?? ""]
    }
    let data = try! JSONSerialization.data(withJSONObject: calendars, options: [.sortedKeys])
    return String(data: data, encoding: .utf8)!
}

func export(_ args: [String]) {
    guard let out = argument("--out", in: args) else { fail("export needs --out FILE") }
    let back = Double(argument("--days-back", in: args) ?? "120") ?? 120
    let ahead = Double(argument("--days-ahead", in: args) ?? "14") ?? 14
    let wanted = Set((argument("--calendars", in: args) ?? "").split(separator: ",").map(String.init).filter { !$0.isEmpty })
    let calendars = store.calendars(for: .event).filter { wanted.isEmpty || wanted.contains($0.calendarIdentifier) }
    let now = Date()
    var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Daydiff//Apple Calendar export//EN", "CALSCALE:GREGORIAN"]
    // EventKit searches at most four years at a time; the window here is far shorter.
    let predicate = store.predicateForEvents(withStart: now.addingTimeInterval(-back * 86400), end: now.addingTimeInterval(ahead * 86400), calendars: calendars)
    for event in store.events(matching: predicate) {
        guard let start = event.startDate, let end = event.endDate else { continue }
        // Each occurrence of a repeating event is its own entry, so its start is part of the id.
        let base = event.calendarItemExternalIdentifier ?? event.eventIdentifier ?? UUID().uuidString
        lines.append("BEGIN:VEVENT")
        lines.append(fold("UID:\(escape(base))-\(utc.string(from: start))"))
        lines.append("DTSTAMP:\(utc.string(from: event.lastModifiedDate ?? now))")
        if event.isAllDay {
            lines.append("DTSTART;VALUE=DATE:\(day.string(from: start))")
            lines.append("DTEND;VALUE=DATE:\(day.string(from: end.addingTimeInterval(1)))")
        } else {
            lines.append("DTSTART:\(utc.string(from: start))")
            lines.append("DTEND:\(utc.string(from: end))")
        }
        lines.append(fold("SUMMARY:\(escape(event.title ?? ""))"))
        if event.availability == .free { lines.append("TRANSP:TRANSPARENT") }
        switch event.status {
        case .canceled: lines.append("STATUS:CANCELLED")
        case .tentative: lines.append("STATUS:TENTATIVE")
        case .confirmed: lines.append("STATUS:CONFIRMED")
        default: break
        }
        if let me = event.attendees?.first(where: { $0.isCurrentUser }) {
            lines.append(fold("ATTENDEE;X-DAYDIFF-SELF=TRUE;PARTSTAT=\(partstat(me.participantStatus)):\(escape(me.url.absoluteString))"))
        }
        lines.append(fold("X-DAYDIFF-CALENDAR:\(escape(event.calendar?.title ?? ""))"))
        lines.append("END:VEVENT")
    }
    lines.append("END:VCALENDAR")
    let text = lines.joined(separator: "\r\n") + "\r\n"
    let url = URL(fileURLWithPath: out)
    do {
        try text.data(using: .utf8)!.write(to: url, options: [.atomic])
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: out)
    } catch {
        fail("Could not write \(out): \(error.localizedDescription)")
    }
    print("{\"calendars\":\(calendars.count)}")
}

let args = Array(CommandLine.arguments.dropFirst())
switch args.first {
case "status":
    print("{\"status\":\"\(statusName(EKEventStore.authorizationStatus(for: .event)))\"}")
case "list":
    requireAccess()
    print(calendarsJson())
case "export":
    requireAccess()
    export(args)
default:
    fail("usage: daydiff-calendar status | list | export --out FILE [--days-back N] [--days-ahead N] [--calendars ID,ID]")
}
