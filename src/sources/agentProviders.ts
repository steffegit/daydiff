import Database from 'better-sqlite3';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { EvidencePart } from '../contracts.js';
import { emptyCoverage } from '../index/repository.js';
import { digest } from '../util/id.js';
import { redactExcerpt, redactText } from '../util/redact.js';
import { MAX_STORED_PARTS_PER_THREAD } from './agents.js';
import { firstPromptTitle, tidyTitle } from './titles.js';
import type { ImportedRecord, ReadResult, SourceAdapter } from './types.js';

export type ProviderKind = 'opencode' | 'github-copilot' | 'pi' | 'cursor' | 'gemini-cli' | 'aider' | 'zed';

export function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        if (typeof record.text === 'string') return record.text;
        if (record.content !== undefined) return contentText(record.content);
      }
      return '';
    }).filter(Boolean).join('\n');
  }
  if (content && typeof content === 'object') {
    const record = content as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if (record.content !== undefined) return contentText(record.content);
  }
  return '';
}

export function normalizeTimestamp(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 100_000_000_000 ? value : value * 1000;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

export function fileMtimeIso(path: string): string {
  try { return statSync(path).mtime.toISOString(); } catch { return new Date(0).toISOString(); }
}

function filesRecursively(root: string, predicate: (name: string) => boolean): string[] {
  const result: string[] = [];
  const walk = (directory: string): void => {
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && predicate(entry.name)) result.push(path);
    }
  };
  walk(root);
  return result.sort();
}

export function jsonlLines(raw: string, path: string, warnings: string[]): string[] {
  const lines = raw.split('\n');
  if (raw.length > 0 && !raw.endsWith('\n')) {
    lines.pop();
    warnings.push(`${basename(path)}: ignored incomplete trailing JSONL record`);
  }
  return lines;
}

export interface ParsedPart {
  id: string;
  timestamp: string;
  actor: EvidencePart['actor'];
  text: string;
  dedupeKey?: string;
}

export interface PartGroup {
  locator: string;
  parts: ParsedPart[];
  files: Set<string>;
  /** The session's name in the app that recorded it, when it keeps one. */
  title?: string;
  /** The folder the session ran in, when the source records it. */
  cwd?: string;
}

export type PartGroups = Map<string, PartGroup>;

/** Records a session's own title or folder, so the record is named the way the app names it. */
export function setGroupInfo(groups: PartGroups, sessionId: string, info: { title?: unknown; cwd?: unknown }, locator: string): void {
  let group = groups.get(sessionId);
  if (!group) {
    group = { locator, parts: [], files: new Set() };
    groups.set(sessionId, group);
  }
  if (typeof info.title === 'string' && info.title.trim()) group.title = info.title;
  if (typeof info.cwd === 'string' && info.cwd.trim()) group.cwd = info.cwd;
}

export function addPart(
  groups: PartGroups,
  sessionId: string,
  part: ParsedPart,
  locator: string,
  file: string,
): void {
  let group = groups.get(sessionId);
  if (!group) {
    group = { locator, parts: [], files: new Set() };
    groups.set(sessionId, group);
  }
  group.files.add(file);
  const key = part.dedupeKey;
  if (key && group.parts.some((existing) => existing.dedupeKey === key)) return;
  group.parts.push(part);
}

export function buildRecords(
  kind: ProviderKind,
  groups: PartGroups,
  root: string,
  warnings: string[],
  quarantined: number,
): ReadResult {
  const records: ImportedRecord[] = [];
  let omittedTotal = 0;
  for (const [sessionId, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sorted = [...group.parts].sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
    if (sorted.length === 0) continue;
    const kept = sorted.slice(0, MAX_STORED_PARTS_PER_THREAD);
    const omitted = sorted.length - kept.length;
    omittedTotal += omitted;
    if (omitted > 0) warnings.push(`${sessionId}: stored first ${MAX_STORED_PARTS_PER_THREAD} snippets; ${omitted} later snippets omitted from the index (original file is unchanged)`);
    const parts: EvidencePart[] = kept.map((part) => ({
      id: part.id, timestamp: part.timestamp, actor: part.actor, text: redactText(part.text),
    }));
    const first = parts[0]?.timestamp ?? new Date(0).toISOString();
    const last = parts.at(-1)?.timestamp ?? first;
    const named = group.title ? tidyTitle(redactText(group.title)) : '';
    const title = named || firstPromptTitle(parts) || `${kind} session ${sessionId.slice(0, 8)}`;
    const combined = parts.map((part) => part.text).join('\n');
    const issue = /\b[A-Z][A-Z0-9]+-\d+\b/.exec(combined)?.[0] ?? null;
    const nativeId = sessionId;
    records.push({
      nativeId,
      timestamp: first,
      endTimestamp: last,
      actor: 'local-user',
      locator: `${group.locator}#${nativeId}`,
      title,
      excerpt: redactExcerpt(combined),
      evidenceType: 'agent-thread',
      issue,
      parts,
      metadata: {
        parser: kind,
        file: [...group.files].map((file) => basename(file)).join(', '),
        eventCount: parts.length,
        omittedSnippets: omitted,
        maxStoredSnippetChars: 4_000,
        ...(group.cwd ? { cwd: group.cwd } : {}),
        titleSource: named ? 'app' : 'prompt',
      },
    });
  }
  const times = records.map((record) => record.timestamp).sort();
  return {
    records,
    nextCursor: null,
    coverage: {
      ...emptyCoverage(),
      first: times[0] ?? null,
      last: times.at(-1) ?? null,
      records: records.length,
      warnings,
      quarantined,
      partial: warnings.length > 0,
    },
  };
}

function openCodeRowText(data: Record<string, unknown>): string {
  const direct = contentText(data.content ?? data.text ?? data.parts);
  if (direct) return direct;
  const message = data.message;
  if (message && typeof message === 'object') {
    const record = message as Record<string, unknown>;
    return contentText(record.content ?? record.text);
  }
  return '';
}

function openCodeRole(table: string, rowType: unknown, data: Record<string, unknown>): string {
  if (typeof data.role === 'string' && (data.role === 'user' || data.role === 'assistant')) return data.role;
  if (table === 'session_message' && (rowType === 'user' || rowType === 'assistant')) return rowType;
  if (rowType === 'user' || rowType === 'assistant') return rowType;
  return '';
}

function readOpenCodeDatabase(
  databasePath: string,
  groups: PartGroups,
  warnings: string[],
): number {
  let quarantined = 0;
  let db: Database.Database | null = null;
  try {
    db = new Database(databasePath, { readonly: true, fileMustExist: true });
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name));
    const tablesToRead = ['session_message', 'message'].filter((table) => tables.has(table));
    if (tablesToRead.length === 0) {
      warnings.push(`${basename(databasePath)}: unsupported OpenCode database schema (no message tables)`);
      return quarantined;
    }
    const seen = new Set<string>();
    for (const table of tablesToRead) {
      const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((row) => row.name));
      if (!columns.has('data') || !columns.has('id') || !columns.has('session_id')) continue;
      const timeColumn = columns.has('time_created') ? 'time_created' : 'NULL';
      const typeColumn = columns.has('type') ? 'type' : 'NULL';
      const seqColumn = columns.has('seq') ? 'seq' : 'NULL';
      const rows = db.prepare(`SELECT id, session_id, ${timeColumn} AS time_created, ${typeColumn} AS type, ${seqColumn} AS seq, data FROM ${table} ORDER BY rowid`).all() as Array<{
        id: unknown; session_id: unknown; time_created: unknown; type: unknown; seq: unknown; data: unknown;
      }>;
      for (const row of rows) {
        let data: Record<string, unknown>;
        try {
          const parsed = typeof row.data === 'string' ? JSON.parse(row.data) as unknown : row.data;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
          data = parsed as Record<string, unknown>;
        } catch {
          quarantined += 1;
          if (quarantined <= 5) warnings.push(`${basename(databasePath)}:${table}: quarantined invalid OpenCode message JSON`);
          continue;
        }
        const role = openCodeRole(table, row.type, data);
        if (role !== 'user' && role !== 'assistant') continue;
        const text = openCodeRowText(data);
        if (!text.trim()) continue;
        const time = data.time && typeof data.time === 'object' ? data.time as Record<string, unknown> : null;
        const timestamp = normalizeTimestamp(time?.created ?? time?.completed ?? row.time_created);
        if (!timestamp) {
          quarantined += 1;
          if (quarantined <= 5) warnings.push(`${basename(databasePath)}:${table}: quarantined OpenCode message without a valid timestamp`);
          continue;
        }
        const messageId = typeof row.id === 'string' && row.id ? row.id : digest(JSON.stringify([row.session_id, row.seq, timestamp, text]));
        const sessionId = typeof row.session_id === 'string' && row.session_id ? row.session_id : typeof data.sessionID === 'string' ? data.sessionID : `db-${digest(databasePath)}`;
        const dedupeKey = `${sessionId}:${messageId}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        addPart(groups, sessionId, {
          id: messageId, timestamp, actor: role === 'user' ? 'human' : 'agent', text, dedupeKey,
        }, databasePath, databasePath);
      }
    }
    if (tables.has('session')) {
      const columns = new Set((db.prepare('PRAGMA table_info(session)').all() as Array<{ name: string }>).map((row) => row.name));
      if (columns.has('id') && columns.has('title')) {
        const directory = columns.has('directory') ? 'directory' : 'NULL';
        for (const row of db.prepare(`SELECT id, title, ${directory} AS directory FROM session`).iterate() as Iterable<{ id: unknown; title: unknown; directory: unknown }>) {
          if (typeof row.id !== 'string' || !groups.has(row.id)) continue;
          setGroupInfo(groups, row.id, { title: openCodeTitle(row.title), cwd: row.directory }, databasePath);
        }
      }
    }
  } catch (error) {
    warnings.push(`${basename(databasePath)}: could not read OpenCode database (${error instanceof Error ? error.message : 'unknown error'})`);
  } finally {
    try { db?.close(); } catch { /* ignore close failure */ }
  }
  return quarantined;
}

function readOpenCodeLegacyFiles(
  root: string,
  groups: PartGroups,
  warnings: string[],
): number {
  let quarantined = 0;
  const messageRoot = join(root, 'storage', 'message');
  const files = filesRecursively(messageRoot, (name) => name.endsWith('.json'));
  for (const file of files) {
    let data: Record<string, unknown>;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected object');
      data = parsed as Record<string, unknown>;
    } catch {
      quarantined += 1;
      if (quarantined <= 5) warnings.push(`${basename(file)}: quarantined invalid OpenCode message JSON`);
      continue;
    }
    const role = openCodeRole('message', data.role, data);
    if (role !== 'user' && role !== 'assistant') continue;
    const messageId = typeof data.id === 'string' && data.id ? data.id : basename(file, '.json');
    let text = openCodeRowText(data);
    if (!text) {
      const partRoot = join(root, 'storage', 'part', messageId);
      const partFiles = filesRecursively(partRoot, (name) => name.endsWith('.json'));
      const partTexts: string[] = [];
      for (const partFile of partFiles) {
        try {
          const part = JSON.parse(readFileSync(partFile, 'utf8')) as Record<string, unknown>;
          if (part.type === 'text' && typeof part.text === 'string') partTexts.push(part.text);
        } catch {
          quarantined += 1;
        }
      }
      text = partTexts.join('\n');
    }
    if (!text.trim()) continue;
    const time = data.time && typeof data.time === 'object' ? data.time as Record<string, unknown> : null;
    const timestamp = normalizeTimestamp(time?.created ?? time?.completed) ?? fileMtimeIso(file);
    const sessionId = typeof data.sessionID === 'string' && data.sessionID
      ? data.sessionID
      : typeof data.sessionId === 'string' && data.sessionId ? data.sessionId : `legacy-${digest(messageRoot)}`;
    addPart(groups, sessionId, {
      id: messageId, timestamp, actor: role === 'user' ? 'human' : 'agent', text, dedupeKey: `${sessionId}:${messageId}`,
    }, root, file);
  }
  for (const file of filesRecursively(join(root, 'storage', 'session'), (name) => name.endsWith('.json'))) {
    try {
      const info = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      if (typeof info.id === 'string' && groups.has(info.id)) setGroupInfo(groups, info.id, { title: openCodeTitle(info.title), cwd: info.directory }, root);
    } catch { /* a session file that is not JSON only costs its title */ }
  }
  return quarantined;
}

/** OpenCode names a session "New session - <date>" until it has generated a title. */
function openCodeTitle(value: unknown): string | undefined {
  if (typeof value !== 'string' || /^(?:New|Child) session - \d{4}-/.test(value)) return undefined;
  return value;
}

function readOpenCode(locator: string): ReadResult {
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  let quarantined = 0;
  let stats;
  try { stats = statSync(locator); } catch { stats = null; }
  if (!stats) {
    return { records: [], nextCursor: null, coverage: { ...emptyCoverage(), warnings: ['OpenCode data directory is missing or unreadable'], partial: true } };
  }
  if (stats.isFile()) {
    quarantined += readOpenCodeDatabase(locator, groups, warnings);
  } else {
    let entries: string[] = [];
    try { entries = readdirSync(locator); } catch { warnings.push('OpenCode data directory is unreadable'); }
    const databases = entries
      .filter((name) => /^opencode(?:-[^/]+)?\.db$/.test(name))
      .sort((a, b) => (a === 'opencode.db' ? -1 : b === 'opencode.db' ? 1 : a.localeCompare(b)));
    for (const name of databases) {
      const dbPath = join(locator, name);
      try { if (statSync(dbPath).isFile()) quarantined += readOpenCodeDatabase(dbPath, groups, warnings); } catch { /* skip unreadable db */ }
    }
    quarantined += readOpenCodeLegacyFiles(locator, groups, warnings);
  }
  return buildRecords('opencode', groups, locator, warnings, quarantined);
}

function readCopilot(locator: string): ReadResult {
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  let quarantined = 0;
  let stats;
  try { stats = statSync(locator); } catch { stats = null; }
  if (!stats) {
    return { records: [], nextCursor: null, coverage: { ...emptyCoverage(), warnings: ['GitHub Copilot CLI session-state is missing or unreadable'], partial: true } };
  }
  const files = stats.isFile()
    ? [locator]
    : filesRecursively(locator, (name) => name === 'events.jsonl' || name.endsWith('.jsonl'));
  for (const file of files) {
    let raw: string;
    try { raw = readFileSync(file, 'utf8'); } catch {
      warnings.push(`${basename(file)}: unreadable Copilot CLI session file`);
      continue;
    }
    const fallbackSession = basename(file) === 'events.jsonl' ? basename(dirname(file)) : basename(file, '.jsonl');
    const fallbackTimestamp = fileMtimeIso(file);
    const lines = jsonlLines(raw, file, warnings);
    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue;
      let value: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected object');
        value = parsed as Record<string, unknown>;
      } catch {
        quarantined += 1;
        warnings.push(`${basename(file)}:${index + 1}: quarantined unsupported JSONL record`);
        continue;
      }
      const data = value.data && typeof value.data === 'object' && !Array.isArray(value.data) ? value.data as Record<string, unknown> : null;
      const rawType = typeof value.type === 'string' ? value.type : typeof value.event === 'string' ? value.event : '';
      let role = '';
      if (value.role === 'user' || value.role === 'assistant') role = value.role;
      else if (/^user(?:\.|$)/i.test(rawType)) role = 'user';
      else if (/^assistant(?:\.|$)/i.test(rawType)) role = 'assistant';
      if (!role) continue;
      const text = contentText(
        data?.content ?? data?.text ?? data?.message ?? value.content ?? value.text ?? value.message,
      );
      if (!text.trim()) continue;
      const timestamp = normalizeTimestamp(value.timestamp ?? data?.timestamp ?? value.time ?? data?.time) ?? fallbackTimestamp;
      const sessionId = (typeof value.sessionId === 'string' && value.sessionId)
        || (typeof data?.sessionId === 'string' && data.sessionId)
        || fallbackSession
        || `copilot-${digest(file)}`;
      addPart(groups, sessionId, {
        id: `line-${index + 1}`, timestamp, actor: role === 'user' ? 'human' : 'agent', text,
        dedupeKey: typeof value.id === 'string' && value.id ? `${sessionId}:${value.id}` : `${sessionId}:${timestamp}:${role}:${digest(text)}`,
      }, locator, file);
    }
  }
  return buildRecords('github-copilot', groups, locator, warnings, quarantined);
}

function readPi(locator: string): ReadResult {
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  let quarantined = 0;
  let stats;
  try { stats = statSync(locator); } catch { stats = null; }
  if (!stats) {
    return { records: [], nextCursor: null, coverage: { ...emptyCoverage(), warnings: ['Pi sessions directory is missing or unreadable'], partial: true } };
  }
  const files = stats.isFile() ? [locator] : filesRecursively(locator, (name) => name.endsWith('.jsonl'));
  for (const file of files) {
    let raw: string;
    try { raw = readFileSync(file, 'utf8'); } catch {
      warnings.push(`${basename(file)}: unreadable Pi session file`);
      continue;
    }
    const filenameSession = /(?:^|[\\/])[^\\/_]*_([^\\/]+)\.jsonl$/u.exec(file)?.[1];
    let sessionId = filenameSession || `pi-${digest(file)}`;
    const fallbackTimestamp = fileMtimeIso(file);
    const lines = jsonlLines(raw, file, warnings);
    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue;
      let value: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected object');
        value = parsed as Record<string, unknown>;
      } catch {
        quarantined += 1;
        warnings.push(`${basename(file)}:${index + 1}: quarantined unsupported JSONL record`);
        continue;
      }
      if (value.type === 'session' && typeof value.id === 'string' && value.id) {
        sessionId = value.id;
        continue;
      }
      const message = value.message && typeof value.message === 'object' && !Array.isArray(value.message)
        ? value.message as Record<string, unknown> : null;
      const role = message?.role === 'user' || message?.role === 'assistant'
        ? message.role
        : value.role === 'user' || value.role === 'assistant' ? value.role : '';
      if (!role) continue;
      const text = contentText(message?.content ?? message?.text ?? value.content ?? value.text);
      if (!text.trim()) continue;
      const timestamp = normalizeTimestamp(value.timestamp ?? value.time ?? message?.timestamp) ?? fallbackTimestamp;
      addPart(groups, sessionId, {
        id: `line-${index + 1}`, timestamp, actor: role === 'user' ? 'human' : 'agent', text,
        dedupeKey: typeof value.id === 'string' && value.id ? `${sessionId}:${value.id}` : `${sessionId}:${timestamp}:${role}:${digest(text)}`,
      }, locator, file);
    }
  }
  return buildRecords('pi', groups, locator, warnings, quarantined);
}

export function createProviderAdapter(
  kind: ProviderKind,
  parserVersion: string,
  summary: string,
  reader: (locator: string) => ReadResult,
  missingMessage: string,
): SourceAdapter {
  return {
    type: kind,
    parserVersion,
    detect(locator) {
      try { const stats = statSync(locator); return stats.isDirectory() || stats.isFile(); } catch { return false; }
    },
    preview(locator) {
      let available = false;
      try { const stats = statSync(locator); available = stats.isDirectory() || stats.isFile(); } catch { available = false; }
      return { available, summary, wouldAccess: [locator] };
    },
    readSince: (locator) => reader(locator),
    resolveEvidence(locator, nativeId) {
      return reader(locator).records.find((record) => record.nativeId === nativeId) ?? null;
    },
    health(locator) {
      try {
        const stats = statSync(locator);
        return { available: stats.isDirectory() || stats.isFile(), error: null };
      } catch {
        return { available: false, error: missingMessage };
      }
    },
  };
}

export const openCodeAdapter = createProviderAdapter(
  'opencode',
  'opencode-local-1.0',
  'Reads OpenCode local message data (SQLite in read-only mode or legacy JSON message files) recursively into redacted threads; cloud-only chats are not accessed.',
  readOpenCode,
  'OpenCode data directory is missing or unreadable',
);

export const copilotCliAdapter = createProviderAdapter(
  'github-copilot',
  'copilot-events-1.0',
  'Reads GitHub Copilot CLI local session-state event logs into redacted threads; cloud-only chats are not accessed.',
  readCopilot,
  'GitHub Copilot CLI session-state directory is missing or unreadable',
);

export const piAdapter = createProviderAdapter(
  'pi',
  'pi-jsonl-1.0',
  'Reads Pi local session JSONL files recursively into redacted threads; cloud-only chats are not accessed.',
  readPi,
  'Pi sessions directory is missing or unreadable',
);
