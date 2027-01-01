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
