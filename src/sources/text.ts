import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { redactExcerpt, redactText } from '../util/redact.js';
import { digest } from '../util/id.js';
import { zonedDateTimeToUtc } from '../util/time.js';
import { emptyCoverage } from '../index/repository.js';
import type { AdapterContext, ImportedRecord, ReadResult, SourceAdapter } from './types.js';

function parse(locator: string, context: AdapterContext): ImportedRecord {
  const text = readFileSync(locator, 'utf8');
  const date = /^(?:date|work_date):\s*(\d{4}-\d{2}-\d{2})\s*$/mi.exec(text)?.[1];
  const timestamp = date ? zonedDateTimeToUtc(date, context.timezone, '12:00:00') : statSync(locator).mtime.toISOString();
  const heading = /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
  const title = heading ?? basename(locator).replace(/\.(?:md|txt)$/i, '');
  const issue = /\b[A-Z][A-Z0-9]+-\d+\b/.exec(text)?.[0] ?? null;
  return {
    nativeId: digest(locator), timestamp, locator, title, excerpt: redactExcerpt(text),
    evidenceType: 'note', issue, parts: [{ id: 'note', timestamp, actor: 'human', text: redactText(text) }],
    metadata: { format: 'utf8-text-markdown' },
  };
}

export const textAdapter: SourceAdapter = {
  type: 'text', parserVersion: 'text-1.0',
  detect: (locator) => /\.(?:md|txt)$/i.test(locator),
  preview: (locator) => ({ available: statSync(locator).isFile(), summary: 'Reads one UTF-8 text or Markdown note.', wouldAccess: [locator] }),
  readSince(locator, context): ReadResult {
    const record = parse(locator, context);
    return { records: [record], coverage: { ...emptyCoverage(), first: record.timestamp, last: record.timestamp, records: 1 }, nextCursor: null };
  },
  resolveEvidence: (locator, nativeId, context) => {
    const record = parse(locator, context);
    return record.nativeId === nativeId ? record : null;
  },
  health(locator) {
    try { return { available: statSync(locator).isFile(), error: null }; }
    catch { return { available: false, error: 'File is missing or unreadable' }; }
  },
};
