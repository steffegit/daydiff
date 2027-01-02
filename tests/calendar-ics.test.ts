import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { parseIcs } from '../src/sources/ics.js';
import { CalendarFeeds, maskFeedUrl, normalizeFeedUrl } from '../src/integrations/calendar-feeds.js';
import { cleanupTemp, makeService, tempDir, writeFile } from './helpers.js';

const servers: Server[] = [];
afterEach(async () => {
  cleanupTemp();
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

const NOW = new Date('2027-01-11T07:55:00.000Z');

function calendar(...events: string[]): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', 'X-WR-TIMEZONE:Europe/Bucharest', ...events, 'END:VCALENDAR'].join('\r\n');
}

function event(lines: string[]): string {
  return ['BEGIN:VEVENT', ...lines, 'BEGIN:VALARM', 'TRIGGER:-PT10M', 'SUMMARY:Alarm should be ignored', 'END:VALARM', 'END:VEVENT'].join('\r\n');
}

describe('iCalendar files', () => {
  it('reads timed events in their own time zone and skips all-day, free and cancelled ones', () => {
    const text = calendar(
      event(['UID:one', 'DTSTART;TZID=Europe/Bucharest:20270108T100000', 'DTEND;TZID=Europe/Bucharest:20270108T110000', 'SUMMARY:Pilot workshop APP-51\\, round two']),
      event(['UID:two', 'DTSTART:20270108T120000Z', 'DURATION:PT45M', 'SUMMARY:Vendor call']),
      event(['UID:allday', 'DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270109', 'SUMMARY:Out of office']),
      event(['UID:free', 'DTSTART:20270108T130000Z', 'DTEND:20270108T140000Z', 'TRANSP:TRANSPARENT', 'SUMMARY:Focus']),
      event(['UID:gone', 'DTSTART:20270108T150000Z', 'DTEND:20270108T160000Z', 'STATUS:CANCELLED', 'SUMMARY:Cancelled']),
    );
    const result = parseIcs(text, '/cal.ics', 'UTC', { now: NOW });
    expect(result.records.map((record) => [record.title, record.timestamp, record.endTimestamp])).toEqual([
      ['Pilot workshop APP-51, round two', '2027-01-08T08:00:00.000Z', '2027-01-08T09:00:00.000Z'],
      ['Vendor call', '2027-01-08T12:00:00.000Z', '2027-01-08T12:45:00.000Z'],
    ]);
    expect(result.records.every((record) => record.evidenceType === 'calendar' && record.attendance)).toBe(true);
    expect(result.records.map((record) => record.issue)).toEqual(['APP-51', null]);
    expect(result.coverage.warnings.join(' ')).toMatch(/3 all-day, free or cancelled events were left out/);
  });

  it('expands repeats across a daylight saving change, with exceptions and moved occurrences', () => {
    const text = calendar(
      event([
        'UID:standup', 'DTSTART;TZID=Europe/Bucharest:20270322T093000', 'DTEND;TZID=Europe/Bucharest:20270322T094500',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=6', 'EXDATE;TZID=Europe/Bucharest:20270324T093000', 'SUMMARY:Standup',
      ]),
      event([
        'UID:standup', 'RECURRENCE-ID;TZID=Europe/Bucharest:20270329T093000',
        'DTSTART;TZID=Europe/Bucharest:20270329T110000', 'DTEND;TZID=Europe/Bucharest:20270329T111500', 'SUMMARY:Standup (moved)',
      ]),
    );
    const result = parseIcs(text, '/cal.ics', 'UTC', { now: new Date('2027-03-25T00:00:00Z') });
    const starts = result.records.map((record) => `${record.title} ${record.timestamp}`).sort();
    expect(starts).toEqual([
      'Standup (moved) 2027-03-29T08:00:00.000Z', // after the clocks change: UTC+3
      'Standup 2027-03-22T07:30:00.000Z', // before: UTC+2
      'Standup 2027-03-26T07:30:00.000Z',
      'Standup 2027-03-31T06:30:00.000Z',
      'Standup 2027-04-02T06:30:00.000Z',
    ]);
    expect(new Set(result.records.map((record) => record.nativeId)).size).toBe(5);
  });

  it('expands monthly rules by weekday and keeps a bounded window around today', () => {
    const text = calendar(
      event(['UID:review', 'DTSTART:20260105T140000Z', 'DTEND:20260105T150000Z', 'RRULE:FREQ=MONTHLY;BYDAY=1MO', 'SUMMARY:Monthly review']),
      event(['UID:daily', 'DTSTART:20200101T080000Z', 'DTEND:20200101T081500Z', 'RRULE:FREQ=DAILY', 'SUMMARY:Daily']),
    );
    const result = parseIcs(text, '/cal.ics', 'UTC', { now: NOW });
    const monthly = result.records.filter((record) => record.title === 'Monthly review').map((record) => record.timestamp.slice(0, 10));
    expect(monthly).toEqual(['2026-10-05', '2026-11-02', '2026-12-07', '2027-01-04']);
    const daily = result.records.filter((record) => record.title === 'Daily');
    expect(daily.length).toBe(134); // 13 Sep 2026 to 24 Jan 2027: 120 days back, 14 ahead
  });

  it('uses the user’s reply to an invitation when their email is known', () => {
    const text = calendar(
      event(['UID:a', 'DTSTART:20270108T090000Z', 'DTEND:20270108T100000Z', 'SUMMARY:Accepted', 'ATTENDEE;PARTSTAT=ACCEPTED;CN=Ana:mailto:ana@example.com']),
      event(['UID:b', 'DTSTART:20270108T110000Z', 'DTEND:20270108T120000Z', 'SUMMARY:Declined', 'ATTENDEE;CN="Pop, Ana";PARTSTAT=DECLINED:mailto:ANA@example.com']),
      event(['UID:c', 'DTSTART:20270108T130000Z', 'DTEND:20270108T140000Z', 'SUMMARY:Tentative', 'STATUS:TENTATIVE']),
    );
    const result = parseIcs(text, '/cal.ics', 'UTC', { now: NOW, selfEmail: 'ana@example.com' });
    expect(Object.fromEntries(result.records.map((record) => [record.title, record.attendance]))).toEqual({ Accepted: true, Declined: false, Tentative: false });
  });

  it('rejects files that are not calendars', () => {
    expect(() => parseIcs('hello', '/x.ics', 'UTC')).toThrow(/BEGIN:VCALENDAR/);
  });

  it('imports a calendar file as a source with proposed time for attended events', () => {
    const root = tempDir();
    const file = writeFile(join(root, 'work.ics'), calendar(
      event(['UID:one', 'DTSTART;TZID=Europe/Bucharest:20270108T100000', 'DTEND;TZID=Europe/Bucharest:20270108T110000', 'SUMMARY:Pilot workshop']),
    ));
    const service = makeService(NOW.toISOString());
    service.initProfile({ id: 'work', timezone: 'Europe/Bucharest', locale: 'en', authorizedRoots: [root] });
    try {
      const first = service.import('work', 'calendar-ics', file, { consent: true });
      expect(first.imported).toBe(1);
      expect(service.import('work', 'calendar-ics', file, { consent: true }).imported).toBe(0);
      const activity = service.repo.listActivities('work').find((item) => item.title === 'Pilot workshop');
      expect(activity?.timeEntries[0]).toMatchObject({ workDate: '2027-01-08', proposedSeconds: 3600, origin: 'calendar' });
    } finally { service.close(); }
  });
});

describe('calendar addresses', () => {
  it('accepts https and webcal, masks the secret part, and refuses other addresses', () => {
    expect(normalizeFeedUrl('webcal://p01-caldav.icloud.com/published/2/abc')).toBe('https://p01-caldav.icloud.com/published/2/abc');
    expect(maskFeedUrl('https://calendar.google.com/calendar/ical/me%40x.com/private-0123456789/basic.ics')).toBe('calendar.google.com/….ics');
    expect(() => normalizeFeedUrl('http://example.com/cal.ics')).toThrow(/https/);
    expect(() => normalizeFeedUrl('https://user:pw@example.com/cal.ics')).toThrow(/password/);
    expect(() => normalizeFeedUrl('not a url')).toThrow(/full https/);
  });

  it('downloads a calendar next to the database, imports it, refreshes and forgets it', async () => {
    let body = calendar(event(['UID:one', 'DTSTART:20270108T090000Z', 'DTEND:20270108T100000Z', 'SUMMARY:Planning']));
    let status = 200;
    const server = createServer((_request, response) => { response.statusCode = status; response.setHeader('Content-Type', 'text/calendar'); response.end(body); });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/private-secret-token/basic.ics`;
    const dbPath = join(tempDir(), 'daydiff.sqlite');
    const service = makeService(NOW.toISOString(), dbPath);
    service.initProfile({ id: 'work', timezone: 'UTC', locale: 'en' });
    const feeds = new CalendarFeeds(service);
    try {
      const added = await feeds.add('work', { url, name: 'Work calendar' });
      expect(added.imported).toBe(1);
      expect(added.feed).toMatchObject({ name: 'Work calendar', lastError: null });
      expect(added.feed.address).not.toContain('secret-token');
      expect(JSON.stringify(feeds.list('work'))).not.toContain('secret-token');
      await expect(feeds.add('work', { url })).rejects.toThrow(/already added/);

      body = calendar(
        event(['UID:one', 'DTSTART:20270108T090000Z', 'DTEND:20270108T100000Z', 'SUMMARY:Planning']),
        event(['UID:two', 'DTSTART:20270109T090000Z', 'DTEND:20270109T093000Z', 'SUMMARY:Retro']),
      );
      expect(await feeds.refresh('work')).toEqual({ feeds: 1, imported: 1, failed: 0 });

      status = 404;
      expect(await feeds.refresh('work')).toMatchObject({ failed: 1 });
      expect(feeds.list('work')[0]?.lastError).toMatch(/404; it may have been reset/);

      feeds.remove('work', added.feed.id);
      expect(feeds.list('work')).toEqual([]);
      expect(service.repo.listSources('work').find((source) => source.type === 'calendar-ics')?.enabled).toBe(false);
    } finally { service.close(); }
  });

  it('saves nothing when the first download fails', async () => {
    const server = createServer((_request, response) => { response.end('<html>not a calendar</html>'); });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const service = makeService(NOW.toISOString());
    service.initProfile({ id: 'work', timezone: 'UTC', locale: 'en' });
    try {
      await expect(new CalendarFeeds(service).add('work', { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/x` })).rejects.toThrow(/did not return a calendar/);
      expect(new CalendarFeeds(service).list('work')).toEqual([]);
    } finally { service.close(); }
  });
});
