import type { Activity, AppPreferences, Locale, OutputFormat, Profile } from '../contracts.js';
import { stringifyCsv } from '../util/csv.js';

/** One confirmed block of time, the shape every time tracker import needs. */
export interface TimesheetRow {
  date: string;
  /** Local start time as HH:MM:SS in the profile timezone, when known. */
  start: string | null;
  seconds: number;
  client: string;
  project: string;
  task: string;
  description: string;
  billable: boolean | null;
}

/** The formats that are files for another time tracker, not Daydiff's own outputs. */
export const TRACKER_FORMATS = ['harvest', 'toggl', 'clockify'] as const satisfies readonly OutputFormat[];
export type TrackerFormat = typeof TRACKER_FORMATS[number];

export function isTrackerFormat(format: OutputFormat): format is TrackerFormat {
  return (TRACKER_FORMATS as readonly string[]).includes(format);
}

function localTime(instant: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: string): string => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('hour')}:${part('minute')}:${part('second')}`;
}

/** Confirmed time only, oldest first. Proposed time never leaves Daydiff. */
export function timesheetRows(profile: Profile, activities: Activity[], title: (activity: Activity) => string): TimesheetRow[] {
  const rows: TimesheetRow[] = [];
  for (const activity of activities) {
    for (const entry of activity.timeEntries) {
      if (!entry.confirmedSeconds || entry.confirmedSeconds <= 0) continue;
      rows.push({
        date: entry.workDate,
        start: entry.startAt ? localTime(entry.startAt, profile.timezone) : null,
        seconds: entry.confirmedSeconds,
        client: activity.client ?? '',
        project: activity.project ?? '',
        task: activity.issue ?? '',
        description: title(activity),
        billable: entry.billability === 'BILLABLE' ? true : entry.billability === 'NONBILLABLE' ? false : null,
      });
    }
  }
  return rows.sort((a, b) => `${a.date} ${a.start ?? '99'}`.localeCompare(`${b.date} ${b.start ?? '99'}`));
}

function clock(seconds: number, withSeconds = true): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const head = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return withSeconds ? `${head}:${String(rest).padStart(2, '0')}` : head;
}

function decimalHours(seconds: number): string {
  return String(Math.round((seconds / 3600) * 100) / 100);
}

function usDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${month}/${day}/${year}`;
}

function splitName(name: string): [string, string] {
  const trimmed = name.trim();
  const index = trimmed.lastIndexOf(' ');
  return index < 0 ? [trimmed, ''] : [trimmed.slice(0, index), trimmed.slice(index + 1)];
}

type Person = Pick<AppPreferences, 'timesheetName' | 'timesheetEmail'>;

/**
 * A CSV the other tracker's importer accepts. The column names follow each product's import template:
 * Harvest wants decimal hours and the person's name, Toggl and Clockify want the person's email.
 */
export function trackerCsv(format: TrackerFormat, rows: TimesheetRow[], person: Person, excel = false): string {
  if (format === 'harvest') {
    const [first, last] = splitName(person.timesheetName);
    return stringifyCsv(
      ['Date', 'Client', 'Project', 'Task', 'Notes', 'Hours', 'First name', 'Last name'],
      rows.map((row) => [row.date, row.client, row.project, row.task, row.description, decimalHours(row.seconds), first, last]),
      excel,
    );
  }
  if (format === 'toggl') {
    return stringifyCsv(
      ['Email', 'Client', 'Project', 'Task', 'Description', 'Billable', 'Start date', 'Start time', 'Duration', 'Tags'],
      rows.map((row) => [
        person.timesheetEmail, row.client, row.project, row.task, row.description,
        row.billable === null ? '' : row.billable ? 'Yes' : 'No', row.date, row.start ?? '09:00:00', clock(row.seconds), '',
      ]),
      excel,
    );
  }
  return stringifyCsv(
    ['Email', 'Project', 'Client', 'Task', 'Description', 'Tag', 'Billable', 'Start date', 'Start time', 'Duration'],
    rows.map((row) => [
      person.timesheetEmail, row.project, row.client, row.task, row.description, '',
      row.billable === null ? '' : row.billable ? 'Yes' : 'No', usDate(row.date), (row.start ?? '09:00:00').slice(0, 5), clock(row.seconds, false),
    ]),
    excel,
  );
}

export function timesheetCsv(rows: TimesheetRow[], excel = false): string {
  return stringifyCsv(
    ['date', 'start', 'duration_seconds', 'hours', 'client', 'project', 'issue', 'description', 'billable'],
    rows.map((row) => [row.date, row.start ?? '', row.seconds, decimalHours(row.seconds), row.client, row.project, row.task, row.description, row.billable === null ? '' : String(row.billable)]),
    excel,
  );
}

const MARKDOWN: Record<Locale, { title: string; date: string; start: string; time: string; issue: string; work: string; total: string; empty: string }> = {
  en: { title: 'Timesheet', date: 'Date', start: 'Start', time: 'Time', issue: 'Issue', work: 'Work', total: 'Total', empty: 'No confirmed time in this selection.' },
  ro: { title: 'Pontaj', date: 'Data', start: 'Început', time: 'Timp', issue: 'Tichet', work: 'Activitate', total: 'Total', empty: 'Nu există timp confirmat în această selecție.' },
};

function short(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return hours > 0 ? `${hours}h${minutes ? ` ${minutes}m` : ''}` : `${minutes}m`;
}

function cell(value: string): string { return value.replace(/\|/g, '\\|').replace(/\n/g, ' '); }

export function timesheetMarkdown(rows: TimesheetRow[], locale: Locale): string {
  const labels = MARKDOWN[locale];
  const dates = [...new Set(rows.map((row) => row.date))];
  const oneDay = dates.length === 1;
  const lines = [`# ${labels.title}${oneDay ? ` · ${dates[0]}` : ''}`, ''];
  if (rows.length === 0) return `${[...lines, labels.empty].join('\n')}\n`;
  // One day fits a narrow panel: the date goes in the title and the project sits with the work.
  const headers = [...(oneDay ? [] : [labels.date]), labels.start, labels.time, labels.issue, labels.work];
  const align = [...(oneDay ? [] : ['---']), '---', '---:', '---', '---'];
  lines.push(`| ${headers.join(' | ')} |`, `|${align.join('|')}|`);
  for (const row of rows) {
    const project = [row.client, row.project].filter(Boolean).join(' / ');
    const work = project ? `${row.description} (${project})` : row.description;
    const cells = [...(oneDay ? [] : [row.date]), row.start?.slice(0, 5) ?? '', short(row.seconds), row.task, work];
    lines.push(`| ${cells.map(cell).join(' | ')} |`);
  }
  lines.push('', `**${labels.total}:** ${short(rows.reduce((sum, row) => sum + row.seconds, 0))}`);
  return `${lines.join('\n')}\n`;
}
