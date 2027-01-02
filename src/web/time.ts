function intlLocale(locale: 'en' | 'ro' = 'en'): string { return locale === 'ro' ? 'ro-RO' : 'en-GB'; }

export function formatLocal(instant: string, timezone: string, locale: 'en' | 'ro' = 'en'): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: timezone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(instant));
}

export function formatLocalTime(instant: string, timezone: string, locale: 'en' | 'ro' = 'en'): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant));
}

export function formatDateLabel(date: string, locale: 'en' | 'ro' = 'en'): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatDuration(seconds: number | null | undefined, locale: 'en' | 'ro' = 'en'): string {
  if (seconds === null || seconds === undefined) return locale === 'ro' ? 'necunoscut' : 'unknown';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Compact form for dense lists: 2h 45m, 45m, 3h. */
export function formatCompactDuration(seconds: number | null | undefined): string {
  if (!seconds) return '0m';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${String(rest).padStart(2, '0')}m`;
}

function zoneParts(instant: Date, timezone: string): Record<string, number> {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const result: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) if (part.type !== 'literal') result[part.type] = Number(part.value);
  return result;
}

export function zonedTimeToIso(date: string, time: string, timezone: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = target;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const parts = zoneParts(new Date(guess), timezone);
    const represented = Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1, parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0);
    const correction = target - represented;
    guess += correction;
    if (correction === 0) break;
  }
  return new Date(guess).toISOString();
}

export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function pad2(value: number): string { return String(value).padStart(2, '0'); }

export function parseCalendarDate(date: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function todayInTimezone(timezone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function formatFullDateLabel(date: string, locale: 'en' | 'ro' = 'en'): string {
  const parts = parseCalendarDate(date);
  if (!parts) return date;
  return new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
}

export function formatMonthLabel(year: number, monthIndex: number, locale: 'en' | 'ro' = 'en'): string {
  const raw = new Intl.DateTimeFormat(intlLocale(locale), {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthIndex, 1)));
  return raw.charAt(0).toLocaleUpperCase(intlLocale(locale)) + raw.slice(1);
}

export function weekdayLabels(locale: 'en' | 'ro' = 'en'): string[] {
  const formatter = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(Date.UTC(2024, 0, 1 + index))));
}

export function addMonths(date: string, delta: number): string {
  const parts = parseCalendarDate(date);
  if (!parts) return date;
  const total = parts.year * 12 + (parts.month - 1) + delta;
  const year = Math.floor(total / 12);
  const monthIndex = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return `${year}-${pad2(monthIndex + 1)}-${pad2(Math.min(parts.day, lastDay))}`;
}

export function monthGrid(year: number, monthIndex: number): Array<{ date: string; inMonth: boolean }> {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(year, monthIndex, 1 - offset));
  return Array.from({ length: 42 }, (_, index) => {
    const current = new Date(start.getTime() + index * 86_400_000);
    return {
      date: `${current.getUTCFullYear()}-${pad2(current.getUTCMonth() + 1)}-${pad2(current.getUTCDate())}`,
      inMonth: current.getUTCMonth() === monthIndex && current.getUTCFullYear() === year,
    };
  });
}

export function downloadText(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
