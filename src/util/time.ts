export interface DateWindow {
  start: string;
  end: string;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function assertInstant(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid timestamp: ${value}`);
  return date.toISOString();
}

export function assertWorkDate(value: string): string {
  const match = DATE_PATTERN.exec(value);
  if (!match) throw new Error(`Invalid work date ${value}; expected YYYY-MM-DD`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return value;
}

export function addDays(date: string, days: number): string {
  assertWorkDate(date);
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return result.toISOString().slice(0, 10);
}

function zoneParts(instant: Date, timezone: string): Record<string, number> {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const result: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') result[part.type] = Number(part.value);
  }
  return result;
}

export function localDate(instant: string, timezone: string): string {
  const parts = zoneParts(new Date(instant), timezone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function zonedDateTimeToUtc(date: string, timezone: string, time = '00:00:00'): string {
  assertWorkDate(date);
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const [hour, minute, second] = time.split(':').map(Number) as [number, number, number];
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = target;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const parts = zoneParts(new Date(guess), timezone);
    const represented = Date.UTC(
      parts.year ?? 0,
      (parts.month ?? 1) - 1,
      parts.day ?? 1,
      parts.hour ?? 0,
      parts.minute ?? 0,
      parts.second ?? 0,
    );
    const correction = target - represented;
    guess += correction;
    if (correction === 0) break;
  }
  return new Date(guess).toISOString();
}

export function dayWindow(date: string, timezone: string): DateWindow {
  return {
    start: zonedDateTimeToUtc(date, timezone),
    end: zonedDateTimeToUtc(addDays(date, 1), timezone),
  };
}

export function previousWorkingDay(date: string, workingDays: number[], holidays: string[]): string {
  let candidate = addDays(date, -1);
  for (let count = 0; count < 31; count += 1) {
    const [year, month, day] = candidate.split('-').map(Number) as [number, number, number];
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (workingDays.includes(weekday) && !holidays.includes(candidate)) return candidate;
    candidate = addDays(candidate, -1);
  }
  throw new Error('No preceding working day found in the configured calendar');
}

export function suggestedDailyWindow(options: {
  now: string;
  timezone: string;
  workingDays: number[];
  holidays: string[];
  checkpoint: string | null;
}): DateWindow & { suggestedDate: string } {
  const today = localDate(options.now, options.timezone);
  const previous = previousWorkingDay(today, options.workingDays, options.holidays);
  return {
    start: options.checkpoint ?? dayWindow(previous, options.timezone).start,
    end: options.now,
    suggestedDate: options.checkpoint ? localDate(options.checkpoint, options.timezone) : previous,
  };
}

export function inHalfOpenRange(instant: string, window: DateWindow): boolean {
  const value = new Date(instant).getTime();
  return value >= new Date(window.start).getTime() && value < new Date(window.end).getTime();
}

export function splitIntervalAtLocalMidnight(
  start: string,
  end: string,
  timezone: string,
): Array<{ start: string; end: string; workDate: string }> {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (!(endMs > startMs)) return [];
  const result: Array<{ start: string; end: string; workDate: string }> = [];
  let cursor = startMs;
  while (cursor < endMs) {
    const date = localDate(new Date(cursor).toISOString(), timezone);
    const midnight = new Date(zonedDateTimeToUtc(addDays(date, 1), timezone)).getTime();
    const segmentEnd = Math.min(endMs, midnight);
    result.push({
      start: new Date(cursor).toISOString(),
      end: new Date(segmentEnd).toISOString(),
      workDate: date,
    });
    cursor = segmentEnd;
  }
  return result;
}

export function secondsBetween(start: string, end: string): number {
  return Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000));
}

export function formatMinutes(seconds: number | null): string {
  return seconds === null ? 'unknown' : String(Math.round(seconds / 60));
}
