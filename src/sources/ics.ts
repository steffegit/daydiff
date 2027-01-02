import { readFileSync, statSync } from 'node:fs';
import { emptyCoverage } from '../index/repository.js';
import { digest } from '../util/id.js';
import { redactExcerpt, redactText } from '../util/redact.js';
import { addDays, zonedDateTimeToUtc } from '../util/time.js';
import type { AdapterContext, ImportedRecord, ReadResult, SourceAdapter } from './types.js';

/**
 * Reads calendar events from an iCalendar (.ics) file: a downloaded secret calendar address
 * (Google, Outlook, iCloud, Fastmail) or the export of the Apple Calendar helper.
 *
 * Recurring events are expanded for a bounded window around today. All-day events, cancelled
 * events and events shown as free are left out because they are not time the user spent.
 */

export interface IcsOptions {
  /** The user's email: when the event lists them as an attendee, their reply decides attendance. */
  selfEmail?: string | null;
  /** Expansion window; defaults to 120 days back and 14 days ahead. */
  now?: Date;
}

interface Property { name: string; params: Record<string, string>; value: string }
interface RawEvent { props: Property[] }

interface EventTime { utc: string; local: { date: string; time: string }; timezone: string | null; allDay: boolean }

const DAY_MS = 86_400_000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_OCCURRENCES = 2000;
const MAX_STEPS = 100_000;
const ISSUE_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/;

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function parseLine(line: string): Property | null {
  // NAME;PARAM=VALUE;PARAM="quoted:value":VALUE
  let index = 0;
  let inQuotes = false;
  for (; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') inQuotes = !inQuotes;
    else if (char === ':' && !inQuotes) break;
  }
  if (index >= line.length) return null;
  const head = line.slice(0, index);
  const value = line.slice(index + 1);
  const [name, ...rawParams] = head.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  const params: Record<string, string> = {};
  for (const param of rawParams) {
    const eq = param.indexOf('=');
    if (eq > 0) params[param.slice(0, eq).toUpperCase()] = param.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: (name ?? '').toUpperCase(), params, value };
}

function unescapeText(value: string): string {
  return value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
}

function events(text: string): RawEvent[] {
  const found: RawEvent[] = [];
  let current: RawEvent | null = null;
  let depth = 0;
  for (const line of unfold(text)) {
    if (!line.trim()) continue;
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') { current = { props: [] }; depth = 0; continue; }
    if (!current) continue;
    if (upper.startsWith('BEGIN:')) { depth += 1; continue; }
    if (upper.startsWith('END:')) {
      if (depth > 0) { depth -= 1; continue; }
      if (upper === 'END:VEVENT') { found.push(current); current = null; }
      continue;
    }
    if (depth > 0) continue; // VALARM and other nested components
    const property = parseLine(line);
    if (property) current.props.push(property);
  }
  return found;
}

function validZone(zone: string | undefined): string | null {
  if (!zone) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return zone; } catch { return null; }
}

function parseTime(property: Property | undefined, fallbackZone: string): EventTime | null {
  if (!property) return null;
  const raw = property.value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (dateOnly || property.params.VALUE === 'DATE') {
    const match = dateOnly ?? /^(\d{4})(\d{2})(\d{2})/.exec(raw);
    if (!match) return null;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    return { utc: zonedDateTimeToUtc(date, fallbackZone), local: { date, time: '00:00:00' }, timezone: fallbackZone, allDay: true };
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(raw);
  if (!match) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const time = `${match[4]}:${match[5]}:${match[6]}`;
  if (match[7] === 'Z') return { utc: new Date(`${date}T${time}Z`).toISOString(), local: { date, time }, timezone: null, allDay: false };
  const zone = validZone(property.params.TZID) ?? fallbackZone;
  return { utc: zonedDateTimeToUtc(date, zone, time), local: { date, time }, timezone: zone, allDay: false };
}

function parseDuration(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!match) return null;
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  const total = (Number(weeks ?? 0) * 7 * 86400) + (Number(days ?? 0) * 86400) + (Number(hours ?? 0) * 3600) + (Number(minutes ?? 0) * 60) + Number(seconds ?? 0);
  return sign === '-' ? -total : total;
}

function prop(event: RawEvent, name: string): Property | undefined {
  return event.props.find((item) => item.name === name);
}

function weekday(date: string): number { return new Date(`${date}T12:00:00Z`).getUTCDay(); }

function daysInMonth(year: number, month: number): number { return new Date(Date.UTC(year, month, 0)).getUTCDate(); }

function monthDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The local dates an RRULE produces from `from` to `until`. COUNT counts from the first occurrence,
 * so earlier occurrences are walked but not kept.
 */
function expandDates(start: string, rule: string, from: string, until: string): string[] {
  const parts = Object.fromEntries(rule.split(';').map((part) => part.split('=') as [string, string]).map(([key, value]) => [key.toUpperCase(), value]));
  const freq = parts.FREQ;
  const interval = Math.max(1, Number(parts.INTERVAL ?? 1) || 1);
  const count = parts.COUNT ? Number(parts.COUNT) : Infinity;
  const ruleUntil = parts.UNTIL ? `${parts.UNTIL.slice(0, 4)}-${parts.UNTIL.slice(4, 6)}-${parts.UNTIL.slice(6, 8)}` : null;
  const last = ruleUntil && ruleUntil < until ? ruleUntil : until;
  const byDay = parts.BYDAY ? parts.BYDAY.split(',').map((item) => /^([+-]?\d+)?([A-Z]{2})$/.exec(item)).filter((item): item is RegExpExecArray => Boolean(item)) : [];
  const byMonthDay = parts.BYMONTHDAY ? parts.BYMONTHDAY.split(',').map(Number).filter(Number.isFinite) : [];
  const dates: string[] = [];
  let produced = 0;
  let steps = 0;
  const push = (date: string): boolean => {
    steps += 1;
    if (steps > MAX_STEPS) return false;
    if (date < start) return true;
    if (date > last || produced >= count || dates.length >= MAX_OCCURRENCES) return false;
    produced += 1;
    if (date >= from) dates.push(date);
    return true;
  };
  if (freq === 'DAILY') {
    const allowed = byDay.length ? new Set(byDay.map((item) => WEEKDAYS.indexOf(item[2]!))) : null;
    for (let date = start; date <= last; date = addDays(date, interval)) {
      if (allowed && !allowed.has(weekday(date))) continue;
      if (!push(date)) break;
    }
  } else if (freq === 'WEEKLY') {
    const days = byDay.length ? byDay.map((item) => WEEKDAYS.indexOf(item[2]!)).sort((a, b) => a - b) : [weekday(start)];
    // Weeks start on Monday (WKST default).
    const offset = (weekday(start) + 6) % 7;
    for (let weekStart = addDays(start, -offset); weekStart <= last; weekStart = addDays(weekStart, 7 * interval)) {
      let keepGoing = true;
      for (const day of days.map((value) => (value + 6) % 7).sort((a, b) => a - b)) {
        keepGoing = push(addDays(weekStart, day));
        if (!keepGoing) break;
      }
      if (!keepGoing) break;
    }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const [startYear, startMonth, startDay] = start.split('-').map(Number) as [number, number, number];
    const step = freq === 'YEARLY' ? 12 * interval : interval;
    for (let index = 0; ; index += step) {
      const total = startMonth - 1 + index;
      const year = startYear + Math.floor(total / 12);
      const month = (total % 12) + 1;
      if (monthDate(year, month, 1) > last) break;
      const length = daysInMonth(year, month);
      const candidates: number[] = [];
      if (byDay.length) {
        for (const item of byDay) {
          const target = WEEKDAYS.indexOf(item[2]!);
          const matches: number[] = [];
          for (let day = 1; day <= length; day += 1) if (weekday(monthDate(year, month, day)) === target) matches.push(day);
          const ordinal = item[1] ? Number(item[1]) : 0;
          if (ordinal === 0) candidates.push(...matches);
          else {
            const pick = ordinal > 0 ? matches[ordinal - 1] : matches[matches.length + ordinal];
            if (pick) candidates.push(pick);
          }
        }
      } else if (byMonthDay.length) {
        for (const day of byMonthDay) candidates.push(day > 0 ? day : length + day + 1);
      } else candidates.push(startDay);
      let keepGoing = true;
      for (const day of [...new Set(candidates)].filter((value) => value >= 1 && value <= length).sort((a, b) => a - b)) {
        keepGoing = push(monthDate(year, month, day));
        if (!keepGoing) break;
      }
      if (!keepGoing || produced >= count || steps > MAX_STEPS) break;
    }
  } else {
    push(start);
  }
  return dates;
}

function attendanceOf(event: RawEvent, selfEmail: string | null | undefined): boolean {
  const status = prop(event, 'STATUS')?.value.toUpperCase();
  if (status === 'TENTATIVE') return false;
  // The Apple Calendar helper marks the Mac user's own entry, so no email is needed there.
  const marked = event.props.find((item) => item.name === 'ATTENDEE' && item.params['X-DAYDIFF-SELF']?.toUpperCase() === 'TRUE');
  const me = marked ?? (selfEmail
    ? event.props.find((item) => item.name === 'ATTENDEE' && item.value.toLowerCase().replace(/^mailto:/, '') === selfEmail.toLowerCase())
    : undefined);
  if (me) return (me.params.PARTSTAT ?? 'NEEDS-ACTION').toUpperCase() === 'ACCEPTED';
  return true;
}

function occurrenceKey(time: EventTime): string { return time.timezone === null ? time.utc : `${time.local.date}T${time.local.time}`; }

export function parseIcs(text: string, locator: string, timezone: string, options: IcsOptions = {}): ReadResult {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Not an iCalendar file: BEGIN:VCALENDAR is missing');
  const now = options.now ?? new Date();
  const windowStart = new Date(now.getTime() - 120 * DAY_MS).toISOString();
  const windowEnd = new Date(now.getTime() + 14 * DAY_MS).toISOString();
  const untilDate = windowEnd.slice(0, 10);
  const calendarZone = validZone(/^X-WR-TIMEZONE:(.+)$/im.exec(text)?.[1]?.trim()) ?? timezone;
  const records: ImportedRecord[] = [];
  const warnings: string[] = [];
  let quarantined = 0;
  let skipped = 0;

  const raw = events(text);
  // Moved or edited single occurrences of a recurring event replace the generated one.
  const overrides = new Map<string, RawEvent>();
  for (const event of raw) {
    const recurrence = prop(event, 'RECURRENCE-ID');
    const uid = prop(event, 'UID')?.value;
    if (!recurrence || !uid) continue;
    const time = parseTime(recurrence, calendarZone);
    if (time) overrides.set(`${uid}|${occurrenceKey(time)}`, event);
  }

  const emit = (event: RawEvent, uid: string, start: EventTime, seconds: number, occurrence: string | null): void => {
    const status = prop(event, 'STATUS')?.value.toUpperCase();
    const transparent = prop(event, 'TRANSP')?.value.toUpperCase() === 'TRANSPARENT';
    if (status === 'CANCELLED' || transparent || start.allDay || seconds <= 0) { skipped += 1; return; }
    if (start.utc < windowStart || start.utc > windowEnd) return;
    const title = unescapeText(prop(event, 'SUMMARY')?.value ?? '').trim() || 'Busy';
    const end = new Date(new Date(start.utc).getTime() + seconds * 1000).toISOString();
    const attendance = attendanceOf(event, options.selfEmail);
    const nativeId = occurrence ? `${uid}|${occurrence}` : uid;
    records.push({
      nativeId, timestamp: start.utc, endTimestamp: end, locator: `${locator}#${digest(nativeId).slice(0, 12)}`,
      title, excerpt: redactExcerpt(title), evidenceType: 'calendar', attendance, issue: ISSUE_KEY.exec(title)?.[1] ?? null,
      parts: [{ id: `event-${digest(nativeId).slice(0, 10)}`, timestamp: start.utc, actor: 'human', text: redactText(title) }],
      metadata: { uid, ...(occurrence ? { occurrence } : {}), ...(attendance ? {} : { reply: 'not accepted' }) },
    });
  };

  for (const event of raw) {
    try {
      if (prop(event, 'RECURRENCE-ID')) {
        const uid = prop(event, 'UID')?.value;
        const start = parseTime(prop(event, 'DTSTART'), calendarZone);
        const recurrence = parseTime(prop(event, 'RECURRENCE-ID'), calendarZone);
        if (!uid || !start || !recurrence) throw new Error('Moved occurrence without UID or start');
        const end = parseTime(prop(event, 'DTEND'), calendarZone);
        const seconds = end ? (new Date(end.utc).getTime() - new Date(start.utc).getTime()) / 1000 : parseDuration(prop(event, 'DURATION')?.value) ?? 0;
        emit(event, uid, start, seconds, occurrenceKey(recurrence));
        continue;
      }
      const uid = prop(event, 'UID')?.value || digest(event.props.map((item) => `${item.name}:${item.value}`).join('\n'));
      const start = parseTime(prop(event, 'DTSTART'), calendarZone);
      if (!start) throw new Error('Event without a start time');
      const end = parseTime(prop(event, 'DTEND'), calendarZone);
      const seconds = end ? (new Date(end.utc).getTime() - new Date(start.utc).getTime()) / 1000 : parseDuration(prop(event, 'DURATION')?.value) ?? (start.allDay ? 86400 : 0);
      const rule = prop(event, 'RRULE')?.value;
      if (!rule) { emit(event, uid, start, seconds, null); continue; }
      const excluded = new Set<string>();
      for (const exdate of event.props.filter((item) => item.name === 'EXDATE')) {
        for (const value of exdate.value.split(',')) {
          const time = parseTime({ ...exdate, value }, calendarZone);
          if (time) excluded.add(occurrenceKey(time));
        }
      }
      for (const date of expandDates(start.local.date, rule, addDays(windowStart.slice(0, 10), -1), untilDate)) {
        const zone = start.timezone;
        const occurrence: EventTime = zone === null
          ? { ...start, utc: new Date(new Date(start.utc).getTime() + (new Date(`${date}T00:00:00Z`).getTime() - new Date(`${start.local.date}T00:00:00Z`).getTime())).toISOString(), local: { date, time: start.local.time } }
          : { ...start, utc: zonedDateTimeToUtc(date, zone, start.local.time), local: { date, time: start.local.time } };
        const key = occurrenceKey(occurrence);
        if (excluded.has(key)) continue;
        if (overrides.has(`${uid}|${key}`)) continue; // emitted from the override itself
        emit(event, uid, occurrence, seconds, key);
      }
    } catch (error) {
      quarantined += 1;
      warnings.push(error instanceof Error ? error.message : 'Unreadable event');
    }
  }
  if (skipped > 0) warnings.push(`${skipped} all-day, free or cancelled ${skipped === 1 ? 'event was' : 'events were'} left out`);
  const times = records.map((record) => record.timestamp).sort();
  return {
    records, nextCursor: null,
    coverage: { ...emptyCoverage(), first: times[0] ?? null, last: times.at(-1) ?? null, records: records.length, warnings, quarantined },
  };
}

function read(locator: string, context: AdapterContext): ReadResult {
  return parseIcs(readFileSync(locator, 'utf8').replace(/^\uFEFF/, ''), locator, context.timezone, { selfEmail: context.selfEmail ?? null });
}

export const calendarIcsAdapter: SourceAdapter = {
  type: 'calendar-ics', parserVersion: 'calendar-ics-1.0',
  detect: (locator) => /\.ics$/i.test(locator),
  preview: (locator) => ({ available: statSync(locator).isFile(), summary: 'Reads timed calendar events, including repeats, from 120 days back to 14 days ahead.', wouldAccess: [locator] }),
  readSince: read,
  resolveEvidence(locator, nativeId, context) { return read(locator, context).records.find((record) => record.nativeId === nativeId) ?? null; },
  health(locator) { try { return { available: statSync(locator).isFile(), error: null }; } catch { return { available: false, error: 'Calendar file is missing or unreadable' }; } },
};
