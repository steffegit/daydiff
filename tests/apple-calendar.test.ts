import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppleCalendar, type HelperRunner } from '../src/integrations/apple-calendar.js';
import { cleanupTemp, makeService, tempDir } from './helpers.js';

afterEach(() => { cleanupTemp(); });

const NOW = '2027-01-11T07:55:00.000Z';

/** What the EventKit helper writes: UTC times, the Mac user's own attendee marked. */
const EXPORT = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daydiff//Apple Calendar export//EN',
  'BEGIN:VEVENT', 'UID:standup-20270108T070000Z', 'DTSTAMP:20270101T000000Z',
  'DTSTART:20270108T070000Z', 'DTEND:20270108T071500Z', 'SUMMARY:Standup APP-42', 'STATUS:CONFIRMED',
  'ATTENDEE;X-DAYDIFF-SELF=TRUE;PARTSTAT=ACCEPTED:mailto:me@example.com', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:review-20270108T120000Z', 'DTSTAMP:20270101T000000Z',
  'DTSTART:20270108T120000Z', 'DTEND:20270108T130000Z', 'SUMMARY:Design review',
  'ATTENDEE;X-DAYDIFF-SELF=TRUE;PARTSTAT=NEEDS-ACTION:mailto:me@example.com', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:holiday', 'DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270109', 'SUMMARY:Holiday', 'END:VEVENT',
  'END:VCALENDAR', '',
].join('\r\n');

function fakeHelper(options: { access?: string; fail?: string } = {}): { run: HelperRunner; calls: string[][] } {
  const calls: string[][] = [];
  const run: HelperRunner = async (_helper, args) => {
    calls.push(args);
    if (args[0] === 'status') return JSON.stringify({ status: options.access ?? 'not-determined' });
    if (options.fail) throw new Error(options.fail);
    const out = args[args.indexOf('--out') + 1]!;
    writeFileSync(out, EXPORT);
    return '{"calendars":2}';
  };
  return { run, calls };
}

function setup() {
  const dbPath = join(tempDir(), 'daydiff.sqlite');
  const service = makeService(NOW, dbPath);
  service.initProfile({ id: 'work', timezone: 'Europe/Bucharest', locale: 'en' });
  return service;
}

describe('Apple Calendar', () => {
  it('is unavailable without the helper and never runs anything', async () => {
    const service = setup();
    const { run, calls } = fakeHelper();
    try {
      const status = await new AppleCalendar(service, null, run).status('work');
      expect(status).toMatchObject({ available: false, connected: false });
      expect(calls).toEqual([]);
      await expect(new AppleCalendar(service, null, run).connect('work')).rejects.toThrow(/Mac app/);
    } finally { service.close(); }
  });

  it('imports the exported meetings, counts only accepted ones as attended, and stops cleanly', async () => {
    const service = setup();
    const { run, calls } = fakeHelper({ access: 'full-access' });
    const apple = new AppleCalendar(service, '/fake/daydiff-calendar', run);
    try {
      expect((await apple.status('work')).access).toBe('full-access');
      const { imported } = await apple.connect('work');
      expect(imported).toBe(2);
      expect(calls.find((args) => args[0] === 'export')).toEqual(expect.arrayContaining(['--days-back', '120', '--days-ahead', '14']));
      const evidence = service.repo.listEvidence('work');
      const standup = evidence.find((item) => item.title.startsWith('Standup'));
      expect(standup?.issue).toBe('APP-42');
      expect(standup?.metadata.attendance).toBe(true);
      expect(evidence.find((item) => item.title === 'Design review')?.metadata.attendance).toBe(false);
      const status = await apple.status('work');
      expect(status).toMatchObject({ connected: true, records: 2 });

      const locator = service.repo.listSources('work').find((source) => source.id === status.sourceId)!.locator;
      apple.disconnect('work');
      expect(existsSync(locator)).toBe(false);
      expect((await apple.status('work')).connected).toBe(false);
      expect(await apple.refresh('work')).toEqual({ imported: 0, failed: 0 });
    } finally { service.close(); }
  });

  it('records a failed refresh on the source instead of throwing', async () => {
    const service = setup();
    const ok = fakeHelper({ access: 'full-access' });
    try {
      await new AppleCalendar(service, '/fake/daydiff-calendar', ok.run).connect('work');
      const denied = fakeHelper({ access: 'denied', fail: 'Calendar access was denied.' });
      const apple = new AppleCalendar(service, '/fake/daydiff-calendar', denied.run);
      expect(await apple.refresh('work')).toEqual({ imported: 0, failed: 1 });
      expect(await apple.status('work')).toMatchObject({ access: 'denied', connected: true, lastError: 'Calendar access was denied.' });
    } finally { service.close(); }
  });
});
