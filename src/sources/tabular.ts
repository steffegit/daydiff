import { readFileSync, statSync } from 'node:fs';
import { parseCsv } from '../util/csv.js';
import { digest } from '../util/id.js';
import { redactExcerpt, redactText } from '../util/redact.js';
import { assertInstant, assertWorkDate, zonedDateTimeToUtc } from '../util/time.js';
import { emptyCoverage } from '../index/repository.js';
import type { AdapterContext, ImportedRecord, ReadResult, SourceAdapter } from './types.js';

const ACTIVITY_HEADER = 'external_id,date,title,project,issue,minutes,notes';
const CALENDAR_HEADER = 'external_id,start,end,title,attendance,project';

function objectRow(headers: string[], values: string[]): Record<string, string> {
  return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
}

function validHeaders(headers: string[], required: string[], optional: string[]): boolean {
  if (new Set(headers).size !== headers.length) return false;
  const allowed = new Set([...required, ...optional]);
  if (!headers.every((header) => allowed.has(header))) return false;
  return required.every((header) => headers.includes(header));
}

function activityRecords(locator: string, context: AdapterContext): ReadResult {
  const rows = parseCsv(readFileSync(locator, 'utf8').replace(/^\uFEFF/, ''));
  const headers = rows.shift()?.values ?? [];
  if (!validHeaders(headers, ACTIVITY_HEADER.split(','), ['client'])) {
    throw new Error(`Activity CSV header must be ${ACTIVITY_HEADER} (optional client column)`);
  }
  const records: ImportedRecord[] = [];
  const warnings: string[] = [];
  let quarantined = 0;
  for (const row of rows) {
    try {
      const value = objectRow(headers, row.values);
      if (!value.external_id || !value.title) throw new Error('external_id and title are required');
      assertWorkDate(value.date ?? '');
      let minutes: number | undefined;
      if (value.minutes?.trim()) {
        minutes = Number(value.minutes);
        if (!Number.isFinite(minutes) || minutes < 0) throw new Error('minutes must be a non-negative number or empty');
      }
      const timestamp = zonedDateTimeToUtc(value.date ?? '', context.timezone, '12:00:00');
      const notes = value.notes ?? '';
      records.push({
        nativeId: value.external_id, timestamp, locator: `${locator}#row-${row.line}`,
        title: value.title ?? '', excerpt: redactExcerpt(notes || value.title || ''), evidenceType: 'activity-note',
        project: value.project || null, client: value.client || null, issue: value.issue || null, minutes,
        parts: [{ id: `row-${row.line}`, timestamp, actor: 'human', text: redactText(notes || value.title || '') }],
        metadata: { row: row.line },
      });
    } catch (error) {
      quarantined += 1;
      warnings.push(`Line ${row.line}: ${error instanceof Error ? error.message : 'Invalid row'}`);
    }
  }
  const times = records.map((record) => record.timestamp).sort();
  return {
    records, nextCursor: null,
    coverage: { ...emptyCoverage(), first: times[0] ?? null, last: times.at(-1) ?? null, records: records.length, warnings, quarantined },
  };
}

function calendarRecords(locator: string): ReadResult {
  const rows = parseCsv(readFileSync(locator, 'utf8').replace(/^\uFEFF/, ''));
  const headers = rows.shift()?.values ?? [];
  if (!validHeaders(headers, CALENDAR_HEADER.split(','), ['client'])) {
    throw new Error(`Calendar CSV header must be ${CALENDAR_HEADER} (optional client column)`);
  }
  const records: ImportedRecord[] = [];
  const warnings: string[] = [];
  let quarantined = 0;
  for (const row of rows) {
    try {
      const value = objectRow(headers, row.values);
      if (!value.external_id || !value.title) throw new Error('external_id and title are required');
      if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value.start ?? '') || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value.end ?? '')) {
        throw new Error('start and end must include a UTC offset');
      }
      const start = assertInstant(value.start ?? '');
      const end = assertInstant(value.end ?? '');
      if (new Date(end) <= new Date(start)) throw new Error('end must be after start');
      const attendance = ['attended', 'confirmed', 'yes'].includes((value.attendance ?? '').toLowerCase());
      if (!attendance) warnings.push(`Line ${row.line}: invitation is not confirmed as attended; no time proposed`);
      records.push({
        nativeId: value.external_id ?? digest(row.values.join(',')), timestamp: start, endTimestamp: end,
        locator: `${locator}#row-${row.line}`, title: value.title ?? '', excerpt: redactExcerpt(value.title ?? ''),
        evidenceType: 'calendar', project: value.project || null, client: value.client || null, attendance,
        parts: [{ id: `event-${row.line}`, timestamp: start, actor: 'human', text: redactText(value.title ?? '') }],
        metadata: { row: row.line },
      });
    } catch (error) {
      quarantined += 1;
      warnings.push(`Line ${row.line}: ${error instanceof Error ? error.message : 'Invalid row'}`);
    }
  }
  const times = records.map((record) => record.timestamp).sort();
  return {
    records, nextCursor: null,
    coverage: { ...emptyCoverage(), first: times[0] ?? null, last: times.at(-1) ?? null, records: records.length, warnings, quarantined },
  };
}

export const activityCsvAdapter: SourceAdapter = {
  type: 'activity-csv', parserVersion: 'activity-csv-1.1',
  detect: (locator) => /\.csv$/i.test(locator),
  preview: (locator) => ({ available: statSync(locator).isFile(), summary: `Reads ${ACTIVITY_HEADER} rows (optional trailing client column).`, wouldAccess: [locator] }),
  readSince: activityRecords,
  resolveEvidence(locator, nativeId, context) { return activityRecords(locator, context).records.find((record) => record.nativeId === nativeId) ?? null; },
  health(locator) { try { return { available: statSync(locator).isFile(), error: null }; } catch { return { available: false, error: 'CSV is missing or unreadable' }; } },
};

export const calendarCsvAdapter: SourceAdapter = {
  type: 'calendar-csv', parserVersion: 'calendar-csv-1.1',
  detect: (locator) => /\.csv$/i.test(locator),
  preview: (locator) => ({ available: statSync(locator).isFile(), summary: `Reads ${CALENDAR_HEADER} rows with offsets (optional trailing client column).`, wouldAccess: [locator] }),
  readSince: (locator) => calendarRecords(locator),
  resolveEvidence(locator, nativeId) { return calendarRecords(locator).records.find((record) => record.nativeId === nativeId) ?? null; },
  health(locator) { try { return { available: statSync(locator).isFile(), error: null }; } catch { return { available: false, error: 'CSV is missing or unreadable' }; } },
};
