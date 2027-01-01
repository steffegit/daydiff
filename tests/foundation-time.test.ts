import { afterEach, describe, expect, it } from 'vitest';
import type { Activity, EvidencePart } from '../src/contracts.js';
import { inferHumanWindows, summarizeTime } from '../src/time/engine.js';
import { addDays, dayWindow, inHalfOpenRange, localDate, previousWorkingDay, splitIntervalAtLocalMidnight, suggestedDailyWindow, zonedDateTimeToUtc } from '../src/util/time.js';
import { csvCell, parseCsv, stringifyCsv } from '../src/util/csv.js';
import { redactExcerpt, redactText } from '../src/util/redact.js';
import { cleanupTemp } from './helpers.js';

afterEach(cleanupTemp);

function activityWith(entries: Array<Partial<Activity['timeEntries'][number]>>): Activity {
  return {
    id: 'act_test', profileId: 'work', title: 'Test', originalTitle: 'Test', titleRo: null, status: 'drafted',
    originalStatus: 'drafted', project: 'P', client: null, issue: null, confidenceReason: 'test', private: false,
    context: null, contextRo: null, blocker: null, blockerRo: null, excluded: false, revision: 1,
    createdAt: '2027-01-08T00:00:00.000Z', updatedAt: '2027-01-08T00:00:00.000Z', evidence: [],
    timeEntries: entries.map((entry, index) => ({
      id: `time_${index}`, activityId: 'act_test', workDate: '2027-01-08', startAt: null, endAt: null,
      proposedSeconds: null, confirmedSeconds: null, origin: 'user', overlapState: 'UNKNOWN', billability: 'UNDECIDED',
      revision: 1, createdAt: '2027-01-08T00:00:00.000Z', updatedAt: '2027-01-08T00:00:00.000Z', ...entry,
    })),
  };
}

describe('local date and interval logic', () => {
  it('suggests Friday for Monday morning in Europe/Bucharest', () => {
    const suggested = suggestedDailyWindow({
      now: '2027-01-11T07:55:00.000Z', timezone: 'Europe/Bucharest', workingDays: [1, 2, 3, 4, 5], holidays: [], checkpoint: null,
    });
    expect(suggested.suggestedDate).toBe('2027-01-08');
    expect(suggested.start).toBe('2027-01-07T22:00:00.000Z');
    expect(localDate(suggested.start, 'Europe/Bucharest')).toBe('2027-01-08');
  });

  it('skips weekends and configured holidays', () => {
    expect(previousWorkingDay('2027-01-11', [1, 2, 3, 4, 5], [])).toBe('2027-01-08');
    expect(previousWorkingDay('2027-01-11', [1, 2, 3, 4, 5], ['2027-01-08'])).toBe('2027-01-07');
  });

  it('uses half-open ranges so adjacent windows never duplicate events', () => {
    const friday = dayWindow('2027-01-08', 'Europe/Bucharest');
    const saturday = dayWindow('2027-01-09', 'Europe/Bucharest');
    expect(friday.end).toBe(saturday.start);
    expect(inHalfOpenRange(friday.start, friday)).toBe(true);
    expect(inHalfOpenRange(friday.end, friday)).toBe(false);
    expect(inHalfOpenRange(friday.end, saturday)).toBe(true);
  });

  it('handles DST spring-forward and fall-back day lengths', () => {
    const spring = dayWindow('2027-03-28', 'Europe/Bucharest');
    const fall = dayWindow('2027-10-31', 'Europe/Bucharest');
    expect((new Date(spring.end).getTime() - new Date(spring.start).getTime()) / 3_600_000).toBe(23);
    expect((new Date(fall.end).getTime() - new Date(fall.start).getTime()) / 3_600_000).toBe(25);
    expect(localDate('2027-03-28T00:30:00.000Z', 'Europe/Bucharest')).toBe('2027-03-28');
    expect(localDate('2027-03-28T01:30:00.000Z', 'Europe/Bucharest')).toBe('2027-03-28');
    expect(zonedDateTimeToUtc('2027-03-28', 'Europe/Bucharest', '12:00:00')).toBe('2027-03-28T09:00:00.000Z');
  });

  it('splits an interval at local midnight and keeps every second', () => {
    const segments = splitIntervalAtLocalMidnight('2027-01-08T21:30:00.000Z', '2027-01-08T22:30:00.000Z', 'Europe/Bucharest');
    expect(segments.map((segment) => segment.workDate)).toEqual(['2027-01-08', '2027-01-09']);
    expect(segments.map((segment) => (new Date(segment.end).getTime() - new Date(segment.start).getTime()) / 1000)).toEqual([1800, 1800]);
    expect(segments[0]?.end).toBe(segments[1]?.start);
    expect(addDays('2027-01-08', 1)).toBe('2027-01-09');
  });
});

describe('time reconstruction', () => {
  const part = (id: string, timestamp: string, actor: EvidencePart['actor']): EvidencePart => ({ id, timestamp, actor, text: id });

  it('joins adjacent human interactions only within the configurable threshold', () => {
    const parts = [
      part('a', '2027-01-08T09:00:00+02:00', 'human'),
      part('b', '2027-01-08T09:10:00+02:00', 'human'),
      part('c', '2027-01-08T09:21:00+02:00', 'human'),
      part('d', '2027-01-08T09:26:00+02:00', 'human'),
    ];
    const windows = inferHumanWindows(parts, 'Europe/Bucharest', 10);
    expect(windows.map((window) => window.seconds)).toEqual([600, 300]);
    const wider = inferHumanWindows(parts, 'Europe/Bucharest', 15);
    expect(wider.map((window) => window.seconds)).toEqual([1560]);
  });

  it('gives no duration for a single prompt or a long autonomous agent session', () => {
    expect(inferHumanWindows([part('only', '2027-01-08T09:00:00+02:00', 'human')], 'Europe/Bucharest', 10)).toEqual([]);
    const agentHeavy = [
      part('prompt', '2027-01-08T09:00:00+02:00', 'human'),
      part('agent1', '2027-01-08T09:01:00+02:00', 'agent'),
      part('agent2', '2027-01-08T10:50:00+02:00', 'agent'),
      part('agent3', '2027-01-08T11:30:00+02:00', 'agent'),
    ];
    expect(inferHumanWindows(agentHeavy, 'Europe/Bucharest', 10)).toEqual([]);
  });

  it('splits a provisional window that crosses local midnight', () => {
    const parts = [part('a', '2027-01-08T23:30:00+02:00', 'human'), part('b', '2027-01-09T00:20:00+02:00', 'human')];
    const windows = inferHumanWindows(parts, 'Europe/Bucharest', 60);
    expect(windows.map((window) => window.workDate)).toEqual(['2027-01-08', '2027-01-09']);
    expect(windows.map((window) => window.seconds)).toEqual([1800, 1200]);
  });

  it('computes union for overlapping windows and leaves 20 minutes unresolved', () => {
    const summary = summarizeTime([activityWith([
      { startAt: '2027-01-08T09:00:00.000Z', endAt: '2027-01-08T10:00:00.000Z', confirmedSeconds: 3600, overlapState: 'UNRESOLVED' },
      { startAt: '2027-01-08T09:40:00.000Z', endAt: '2027-01-08T10:40:00.000Z', confirmedSeconds: 3600, overlapState: 'UNRESOLVED' },
    ])]);
    expect(summary.confirmedSeconds).toBe(7200);
    expect(summary.uniqueSeconds).toBe(6000);
    expect(summary.unresolvedOverlapSeconds).toBe(1200);
    expect(summary.durationOnly).toBe(false);
  });

  it('flags duration-only entries as impossible to check for overlap and keeps unknown observed time absent', () => {
    const summary = summarizeTime([activityWith([
      { confirmedSeconds: 3600, overlapState: 'UNKNOWN', proposedSeconds: null },
    ])]);
    expect(summary.confirmedSeconds).toBe(3600);
    expect(summary.uniqueSeconds).toBe(3600);
    expect(summary.durationOnly).toBe(true);
    expect(summary.observedSeconds).toBeNull();
  });
});

describe('CSV and redaction utilities', () => {
  it('parses quoted CSV and neutralizes spreadsheet formulas', () => {
    const rows = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n');
    expect(rows[1]?.values).toEqual(['x, y', 'say "hi"']);
    expect(csvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(stringifyCsv(['a', 'b'], [['=1+1', 'normal']], true).startsWith('\uFEFF')).toBe(true);
  });

  it('redacts credentials, emails, long identifiers and home paths', () => {
    const redacted = redactText('Authorization: Bearer abcdefghijklmnop email me@example.com password=hunter2 key sk-1234567890abcdef');
    expect(redacted).not.toContain('abcdefghijklmnop');
    expect(redacted).not.toContain('me@example.com');
    expect(redacted).not.toContain('hunter2');
    expect(redacted).not.toContain('sk-1234567890abcdef');
    expect(redactExcerpt('line1\nline2', 100)).toBe('line1 line2');
  });
});
