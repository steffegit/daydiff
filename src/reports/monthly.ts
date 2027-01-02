import type { Activity, DaySummary, Locale, Profile } from '../contracts.js';
import { addDays } from '../util/time.js';

/** Confirmed time for one calendar month, the shape the company report needs. */
export interface MonthlyReport {
  month: string;
  profile: { id: string; name: string };
  person: string;
  locale: Locale;
  generatedAt: string;
  totalSeconds: number;
  billableSeconds: number;
  daysWorked: number;
  /** Working days with work on them that were never confirmed. */
  unconfirmedDays: string[];
  projects: Array<{ name: string; client: string | null; color: string | null; seconds: number }>;
  issues: Array<{ key: string; title: string; seconds: number }>;
  days: Array<{ date: string; seconds: number; confirmed: boolean; tasks: string[] }>;
}

export function monthBounds(month: string): { from: string; to: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('month must be YYYY-MM');
  const from = `${month}-01`;
  const to = addDays(addDays(from, 32).slice(0, 8) + '01', -1);
  return { from, to };
}

export function buildMonthlyReport(input: {
  profile: Profile; month: string; locale: Locale; person: string; generatedAt: string;
  activities: Activity[]; days: DaySummary[]; projectColors: Map<string, string | null>;
  title: (activity: Activity) => string;
}): MonthlyReport {
  const { from, to } = monthBounds(input.month);
  const projects = new Map<string, { name: string; client: string | null; color: string | null; seconds: number }>();
  const issues = new Map<string, { key: string; title: string; seconds: number }>();
  const perDay = new Map<string, { seconds: number; tasks: Map<string, number> }>();
  let totalSeconds = 0;
  let billableSeconds = 0;
  for (const activity of input.activities) {
    if (activity.private || activity.excluded) continue;
    for (const entry of activity.timeEntries) {
      const seconds = entry.confirmedSeconds ?? 0;
      if (seconds <= 0 || entry.workDate < from || entry.workDate > to) continue;
      totalSeconds += seconds;
      if (entry.billability === 'BILLABLE') billableSeconds += seconds;
      const projectName = activity.project ?? '';
      const projectKey = `${activity.client ?? ''}\u001f${projectName}`;
      const project = projects.get(projectKey) ?? { name: projectName, client: activity.client, color: (activity.projectId ? input.projectColors.get(activity.projectId) : null) ?? null, seconds: 0 };
      project.seconds += seconds;
      projects.set(projectKey, project);
      if (activity.issue) {
        const issue = issues.get(activity.issue) ?? { key: activity.issue, title: input.title(activity), seconds: 0 };
        issue.seconds += seconds;
        issues.set(activity.issue, issue);
      }
      const day = perDay.get(entry.workDate) ?? { seconds: 0, tasks: new Map<string, number>() };
      day.seconds += seconds;
      const title = input.title(activity);
      day.tasks.set(title, (day.tasks.get(title) ?? 0) + seconds);
      perDay.set(entry.workDate, day);
    }
  }
  const summaries = new Map(input.days.map((day) => [day.date, day]));
  const unconfirmedDays = input.days
    .filter((day) => day.date >= from && day.date <= to && day.workingDay && !day.holiday && day.evidenceCount > 0 && !day.reviewed)
    .map((day) => day.date)
    .sort();
  const days = [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => ({
    date, seconds: day.seconds, confirmed: summaries.get(date)?.reviewed ?? false,
    tasks: [...day.tasks.entries()].sort((a, b) => b[1] - a[1]).map(([title]) => title),
  }));
  return {
    month: input.month, profile: { id: input.profile.id, name: input.profile.name }, person: input.person,
    locale: input.locale, generatedAt: input.generatedAt, totalSeconds, billableSeconds, daysWorked: days.length, unconfirmedDays,
    projects: [...projects.values()].sort((a, b) => b.seconds - a.seconds),
    issues: [...issues.values()].sort((a, b) => b.seconds - a.seconds),
    days,
  };
}

const TEXT = {
  en: {
    title: 'Work report', total: 'Confirmed time', days: 'Days worked', billable: 'Billable', average: 'Per day worked',
    projects: 'By project', issues: 'By issue', daily: 'Day by day', project: 'Project', client: 'Client', share: 'Share',
    time: 'Time', issue: 'Issue', work: 'Work', date: 'Date', none: 'No project', empty: 'No confirmed time this month.',
    unconfirmed: (count: number, list: string) => `${count} working ${count === 1 ? 'day has' : 'days have'} work that is not confirmed and is not included: ${list}.`,
    footer: (date: string) => `Only confirmed time is included. Prepared with Daydiff on ${date}.`,
    prepared: 'Prepared by',
  },
  ro: {
    title: 'Raport de activitate', total: 'Timp confirmat', days: 'Zile lucrate', billable: 'Facturabil', average: 'Pe zi lucrată',
    projects: 'Pe proiecte', issues: 'Pe tichete', daily: 'Zi cu zi', project: 'Proiect', client: 'Client', share: 'Pondere',
    time: 'Timp', issue: 'Tichet', work: 'Activitate', date: 'Data', none: 'Fără proiect', empty: 'Nu există timp confirmat în această lună.',
    unconfirmed: (count: number, list: string) => `${count} ${count === 1 ? 'zi lucrătoare are' : 'zile lucrătoare au'} activitate neconfirmată, care nu este inclusă: ${list}.`,
    footer: (date: string) => `Este inclus doar timpul confirmat. Pregătit cu Daydiff la ${date}.`,
    prepared: 'Pregătit de',
  },
} as const;

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function hours(seconds: number, locale: Locale): string {
  const value = Math.round((seconds / 3600) * 10) / 10;
  return `${value.toLocaleString(locale === 'ro' ? 'ro-RO' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
}

function safeColor(color: string | null): string {
  return color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#8a8f98';
}

/** A self-contained, printable page. No scripts, no external requests. */
export function monthlyReportHtml(report: MonthlyReport): string {
  const text = TEXT[report.locale];
  const intl = report.locale === 'ro' ? 'ro-RO' : 'en-GB';
  const monthName = new Intl.DateTimeFormat(intl, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${report.month}-15T12:00:00Z`));
  const dayLabel = (date: string): string => new Intl.DateTimeFormat(intl, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
  const generated = new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(report.generatedAt));
  const total = Math.max(1, report.totalSeconds);
  const stat = (label: string, value: string): string => `<div class="stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;

  const projectRows = report.projects.map((project) => {
    const share = Math.round((project.seconds / total) * 100);
    return `<tr><td><span class="dot" style="background:${safeColor(project.color)}"></span>${escapeHtml(project.name || text.none)}</td>`
      + `<td class="muted">${escapeHtml(project.client ?? '')}</td><td class="num">${hours(project.seconds, report.locale)}</td>`
      + `<td class="share"><span class="bar"><i style="width:${share}%;background:${safeColor(project.color)}"></i></span><span class="num">${share}%</span></td></tr>`;
  }).join('');
  const issueRows = report.issues.map((issue) => `<tr><td class="key">${escapeHtml(issue.key)}</td><td>${escapeHtml(issue.title)}</td><td class="num">${hours(issue.seconds, report.locale)}</td></tr>`).join('');
  const dayRows = report.days.map((day) => `<tr><td class="date">${escapeHtml(dayLabel(day.date))}</td><td class="num">${hours(day.seconds, report.locale)}</td><td>${escapeHtml(day.tasks.slice(0, 3).join('; '))}${day.tasks.length > 3 ? ` <span class="muted">+${day.tasks.length - 3}</span>` : ''}</td></tr>`).join('');

  const body = report.totalSeconds === 0
    ? `<p class="empty">${escapeHtml(text.empty)}</p>`
    : `<section class="stats">
        ${stat(text.total, hours(report.totalSeconds, report.locale))}
        ${stat(text.days, String(report.daysWorked))}
        ${stat(text.average, hours(report.totalSeconds / Math.max(1, report.daysWorked), report.locale))}
        ${report.billableSeconds > 0 ? stat(text.billable, hours(report.billableSeconds, report.locale)) : ''}
      </section>
      ${report.unconfirmedDays.length > 0 ? `<p class="note">${escapeHtml(text.unconfirmed(report.unconfirmedDays.length, report.unconfirmedDays.map(dayLabel).join(', ')))}</p>` : ''}
      <h2>${escapeHtml(text.projects)}</h2>
      <table><thead><tr><th>${escapeHtml(text.project)}</th><th>${escapeHtml(text.client)}</th><th class="num">${escapeHtml(text.time)}</th><th>${escapeHtml(text.share)}</th></tr></thead><tbody>${projectRows}</tbody></table>
      ${report.issues.length > 0 ? `<h2>${escapeHtml(text.issues)}</h2><table><thead><tr><th>${escapeHtml(text.issue)}</th><th>${escapeHtml(text.work)}</th><th class="num">${escapeHtml(text.time)}</th></tr></thead><tbody>${issueRows}</tbody></table>` : ''}
      <h2>${escapeHtml(text.daily)}</h2>
      <table class="days"><thead><tr><th>${escapeHtml(text.date)}</th><th class="num">${escapeHtml(text.time)}</th><th>${escapeHtml(text.work)}</th></tr></thead><tbody>${dayRows}</tbody></table>`;

  return `<!DOCTYPE html>
<html lang="${report.locale}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(`${text.title} · ${monthName} · ${report.person}`)}</title>
<style>
  @page { size: A4; margin: 16mm 16mm 18mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; color: #1c1d21; font: 10pt/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; font-variant-numeric: tabular-nums; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; padding-bottom: 14px; border-bottom: 1.5px solid #1c1d21; }
  h1 { margin: 0; font-size: 20pt; font-weight: 650; letter-spacing: -0.01em; }
  .sub { margin-top: 2px; color: #5b5f69; font-size: 11pt; }
  .who { text-align: right; color: #5b5f69; font-size: 9pt; }
  .who strong { display: block; color: #1c1d21; font-size: 10.5pt; font-weight: 600; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 18px 0 6px; }
  .stat { padding: 10px 12px; border: 1px solid #e3e4e8; border-radius: 6px; }
  .stat span { display: block; color: #5b5f69; font-size: 8.5pt; }
  .stat strong { display: block; margin-top: 2px; font-size: 15pt; font-weight: 600; }
  .note { margin: 12px 0 0; padding: 8px 10px; border-left: 2px solid #c98a12; background: #fbf6ea; color: #5b4712; font-size: 9pt; }
  h2 { margin: 22px 0 6px; font-size: 11pt; font-weight: 600; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; }
  th { padding: 5px 6px; border-bottom: 1px solid #c9cbd1; color: #5b5f69; font-size: 8.5pt; font-weight: 500; text-align: left; }
  td { padding: 5px 6px; border-bottom: 1px solid #eceef1; vertical-align: top; }
  tr { break-inside: avoid; }
  .num { text-align: right; white-space: nowrap; }
  .muted { color: #5b5f69; }
  .key { font: 9pt ui-monospace, "SF Mono", Menlo, monospace; white-space: nowrap; }
  .date { white-space: nowrap; width: 1%; }
  .days td:nth-child(2) { width: 1%; }
  .dot { display: inline-block; width: 7px; height: 7px; margin-right: 7px; border-radius: 50%; vertical-align: 1px; }
  .share { width: 32%; white-space: nowrap; }
  .bar { display: inline-block; width: calc(100% - 44px); height: 6px; margin-right: 8px; border-radius: 3px; background: #eceef1; vertical-align: 1px; overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 3px; }
  .share .num { display: inline-block; width: 34px; }
  .empty { margin-top: 28px; color: #5b5f69; }
  @media screen { body { max-width: 820px; margin: 0 auto; padding: 32px 36px 40px; } }
  footer { margin-top: 26px; padding-top: 8px; border-top: 1px solid #e3e4e8; color: #8a8f98; font-size: 8pt; }
</style>
</head>
<body>
<header>
  <div><h1>${escapeHtml(text.title)}</h1><div class="sub">${escapeHtml(monthName)}</div></div>
  <div class="who">${escapeHtml(text.prepared)}<strong>${escapeHtml(report.person)}</strong>${report.person === report.profile.name ? '' : escapeHtml(report.profile.name)}</div>
</header>
${body}
<footer>${escapeHtml(text.footer(generated))}</footer>
</body>
</html>`;
}
