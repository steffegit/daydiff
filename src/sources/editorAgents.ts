import Database from 'better-sqlite3';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { emptyCoverage } from '../index/repository.js';
import { digest } from '../util/id.js';
import {
  addPart, buildRecords, contentText, createProviderAdapter, fileMtimeIso, jsonlLines, normalizeTimestamp,
  type ParsedPart, type PartGroups, setGroupInfo,
} from './agentProviders.js';
import type { ReadResult, SourceAdapter } from './types.js';

/**
 * Readers for editor and CLI agents beyond the original set: Cursor, Gemini CLI, Aider and Zed.
 * All of them open local files read-only. Cloud-only chats are never reached.
 */

/** Threads older than this are skipped, matching the calendar window. */
const WINDOW_DAYS = 120;
/**
 * Zed and Aider do not record when each message was sent. Messages of a thread are spread
 * between its start and its last change only when that span is short enough to be one sitting;
 * otherwise they all carry the start time, so no time is proposed from a guess.
 */
const MAX_ESTIMATED_SPAN_MS = 3 * 3600 * 1000;

function missing(message: string): ReadResult {
  return { records: [], nextCursor: null, coverage: { ...emptyCoverage(), warnings: [message], partial: true } };
}

function windowStart(): number {
  return Date.now() - WINDOW_DAYS * 24 * 3600 * 1000;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}

interface UntimedMessage { id: string; actor: ParsedPart['actor']; text: string }

/** Gives untimed messages timestamps from the thread's start and end, see MAX_ESTIMATED_SPAN_MS. */
function spreadMessages(messages: UntimedMessage[], startIso: string, endIso: string): ParsedPart[] {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  const span = end - start;
  const spread = Number.isFinite(span) && span > 0 && span <= MAX_ESTIMATED_SPAN_MS && messages.length > 1;
  return messages.map((message, index) => ({
    id: message.id,
    actor: message.actor,
    text: message.text,
    timestamp: new Date(spread ? start + Math.round((span * index) / (messages.length - 1)) : start).toISOString(),
  }));
}

function openReadOnly(path: string): Database.Database {
  return new Database(path, { readonly: true, fileMustExist: true });
}

// ---------------------------------------------------------------------------------------------
// Cursor: globalStorage/state.vscdb, table cursorDiskKV. composerData:<id> holds one chat and
// bubbleId:<composerId>:<bubbleId> holds each message (type 1 is the person, 2 the agent).

function cursorDatabasePath(locator: string): string {
  try {
    if (statSync(locator).isDirectory()) return join(locator, 'state.vscdb');
  } catch { /* fall through */ }
  return locator;
}

function jsonValue(value: unknown): Record<string, unknown> | null {
  try {
    const text = Buffer.isBuffer(value) ? value.toString('utf8') : typeof value === 'string' ? value : null;
    if (!text) return null;
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function cursorActor(type: unknown): ParsedPart['actor'] | null {
  if (type === 1 || type === 'user') return 'human';
  if (type === 2 || type === 'ai' || type === 'assistant') return 'agent';
  return null;
}

function readCursor(locator: string): ReadResult {
  const path = cursorDatabasePath(locator);
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  let quarantined = 0;
  let db: Database.Database | null = null;
  try {
    db = openReadOnly(path);
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name));
    if (!tables.has('cursorDiskKV')) return missing(`${basename(path)}: no Cursor chat table found`);
    const since = windowStart();
    const composers = db.prepare("SELECT key, value FROM cursorDiskKV WHERE key >= 'composerData:' AND key < 'composerData;'").iterate() as Iterable<{ key: string; value: unknown }>;
    const bubble = db.prepare('SELECT value FROM cursorDiskKV WHERE key = ?');
    const bubbles = db.prepare('SELECT key, value FROM cursorDiskKV WHERE key >= ? AND key < ?');
    for (const row of composers) {
      if (row.value === null || row.value === undefined) continue;
      const composer = jsonValue(row.value);
      if (!composer) { quarantined += 1; continue; }
      const composerId = typeof composer.composerId === 'string' ? composer.composerId : row.key.slice('composerData:'.length);
      const created = normalizeTimestamp(composer.createdAt);
      const updated = normalizeTimestamp(composer.lastUpdatedAt) ?? created;
      if (!created || !updated || new Date(updated).getTime() < since) continue;
      const untimed: Array<UntimedMessage & { timestamp: string | null }> = [];
      const headers = Array.isArray(composer.fullConversationHeadersOnly) ? composer.fullConversationHeadersOnly : [];
      if (headers.length > 0) {
        for (const header of headers) {
          if (!header || typeof header !== 'object') continue;
          const bubbleId = (header as Record<string, unknown>).bubbleId;
          if (typeof bubbleId !== 'string') continue;
          const value = jsonValue((bubble.get(`bubbleId:${composerId}:${bubbleId}`) as { value: unknown } | undefined)?.value);
          if (!value) continue;
          const actor = cursorActor(value.type ?? (header as Record<string, unknown>).type);
          const text = typeof value.text === 'string' ? value.text : '';
          if (!actor || !text.trim()) continue;
          untimed.push({ id: bubbleId, actor, text, timestamp: normalizeTimestamp(value.createdAt) });
        }
      } else if (Array.isArray(composer.conversation) && composer.conversation.length > 0) {
        // Older Cursor versions kept the messages inside the chat record.
        for (const [index, item] of composer.conversation.entries()) {
          if (!item || typeof item !== 'object') continue;
          const value = item as Record<string, unknown>;
          const actor = cursorActor(value.type);
          const text = typeof value.text === 'string' ? value.text : '';
          if (!actor || !text.trim()) continue;
          untimed.push({ id: typeof value.bubbleId === 'string' ? value.bubbleId : `m${index}`, actor, text, timestamp: normalizeTimestamp(value.createdAt) });
        }
      }
      if (untimed.length === 0) {
        // Recent Cursor builds leave the header list empty; the messages are still stored under the chat's id.
        const rows = bubbles.all(`bubbleId:${composerId}:`, `bubbleId:${composerId};`) as Array<{ key: string; value: unknown }>;
        const found: Array<UntimedMessage & { timestamp: string | null }> = [];
        for (const item of rows) {
          const value = jsonValue(item.value);
          if (!value) continue;
          const actor = cursorActor(value.type);
          const text = typeof value.text === 'string' ? value.text : '';
          if (!actor || !text.trim()) continue;
          found.push({ id: item.key.slice(`bubbleId:${composerId}:`.length), actor, text, timestamp: normalizeTimestamp(value.createdAt) });
        }
        found.sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? '') || a.id.localeCompare(b.id));
        untimed.push(...found);
      }
      if (untimed.length === 0) continue;
      setGroupInfo(groups, composerId, { title: composer.name }, path);
      // Newer bubbles carry their own time; older ones fall back to the chat's start and end.
      const spread = spreadMessages(untimed, created, updated);
      for (const [index, message] of untimed.entries()) {
        const timestamp = message.timestamp ?? spread[index]?.timestamp ?? created;
        addPart(groups, composerId, {
          id: message.id, actor: message.actor, text: message.text, timestamp, dedupeKey: `${composerId}:${message.id}`,
        }, path, path);
      }
    }
  } catch (error) {
    warnings.push(`${basename(path)}: could not read Cursor history (${errorText(error)})`);
  } finally {
    try { db?.close(); } catch { /* ignore close failure */ }
  }
  return buildRecords('cursor', groups, path, warnings, quarantined);
}

function countCursor(locator: string, sinceMs: number): number {
  let db: Database.Database | null = null;
  try {
    db = openReadOnly(cursorDatabasePath(locator));
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map((row) => row.name));
    if (tables.has('composerHeaders')) {
      return (db.prepare('SELECT COUNT(*) AS n FROM composerHeaders WHERE lastUpdatedAt >= ?').get(sinceMs) as { n: number }).n;
    }
    let count = 0;
    for (const row of db.prepare("SELECT value FROM cursorDiskKV WHERE key >= 'composerData:' AND key < 'composerData;'").iterate() as Iterable<{ value: unknown }>) {
      const updated = normalizeTimestamp(jsonValue(row.value)?.lastUpdatedAt);
      if (updated && new Date(updated).getTime() >= sinceMs) count += 1;
    }
    return count;
  } catch {
    return 0;
  } finally {
    try { db?.close(); } catch { /* ignore close failure */ }
  }
}

// ---------------------------------------------------------------------------------------------
// Gemini CLI: ~/.gemini/tmp/<project hash>/chats/session-*.json (one conversation record) or
// session-*.jsonl (records, partial updates and rewinds), plus the older logs.json of prompts.

function geminiActor(type: unknown): ParsedPart['actor'] | null {
  if (type === 'user') return 'human';
  if (type === 'gemini' || type === 'model' || type === 'assistant') return 'agent';
  return null;
}

function walkFiles(root: string, accept: (name: string, path: string) => boolean, maxDepth: number): string[] {
  const result: string[] = [];
  const walk = (directory: string, depth: number): void => {
    if (depth > maxDepth) return;
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path, depth + 1);
      else if (entry.isFile() && accept(entry.name, path)) result.push(path);
    }
  };
  walk(root, 0);
  return result.sort();
}

function geminiFiles(locator: string): string[] {
  try {
    if (statSync(locator).isFile()) return [locator];
  } catch { return []; }
  return walkFiles(locator, (name) => /^session-.+\.jsonl?$/.test(name) || name === 'logs.json', 4);
}

type GeminiMessage = Record<string, unknown>;

function applyGeminiLines(raw: string, file: string, warnings: string[]): { sessionId: string | null; messages: GeminiMessage[]; quarantined: number } {
  let sessionId: string | null = null;
  let quarantined = 0;
  let messages: GeminiMessage[] = [];
  for (const line of jsonlLines(raw, file, warnings)) {
    if (!line.trim()) continue;
    let value: Record<string, unknown>;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected object');
      value = parsed as Record<string, unknown>;
    } catch {
      quarantined += 1;
      continue;
    }
    if (typeof value.$rewindTo === 'string') {
      const at = messages.findIndex((message) => message.id === value.$rewindTo);
      if (at >= 0) messages = messages.slice(0, at);
      continue;
    }
    const patch = value.$set ?? value.$patch;
    if (patch && typeof patch === 'object') {
      const record = patch as Record<string, unknown>;
      if (typeof record.sessionId === 'string') sessionId = record.sessionId;
      if (Array.isArray(record.messages)) messages = record.messages.filter((item) => item && typeof item === 'object') as GeminiMessage[];
      continue;
    }
    if (typeof value.sessionId === 'string' && !('type' in value)) sessionId = value.sessionId;
    if (Array.isArray(value.messages)) {
      messages = value.messages.filter((item) => item && typeof item === 'object') as GeminiMessage[];
      continue;
    }
    if ('type' in value && ('content' in value || 'timestamp' in value)) {
      const at = typeof value.id === 'string' ? messages.findIndex((message) => message.id === value.id) : -1;
      if (at >= 0) messages[at] = { ...messages[at], ...value };
      else messages.push(value);
    }
  }
  return { sessionId, messages, quarantined };
}

function readGemini(locator: string): ReadResult {
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  let quarantined = 0;
  const files = geminiFiles(locator);
  if (files.length === 0) {
    try { statSync(locator); } catch { return missing('Gemini CLI data directory is missing or unreadable'); }
  }
  const since = windowStart();
  for (const file of files) {
    try { if (statSync(file).mtimeMs < since) continue; } catch { continue; }
    let raw: string;
    try { raw = readFileSync(file, 'utf8'); } catch {
      warnings.push(`${basename(file)}: unreadable Gemini CLI session file`);
      continue;
    }
    const fallback = fileMtimeIso(file);
    if (basename(file) === 'logs.json') {
      // Older Gemini CLI kept only the prompts: [{ sessionId, messageId, type, message, timestamp }].
      let entries: unknown;
      try { entries = JSON.parse(raw); } catch { quarantined += 1; continue; }
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const value = entry as Record<string, unknown>;
        const actor = geminiActor(value.type);
        const text = typeof value.message === 'string' ? value.message : '';
        if (!actor || !text.trim()) continue;
        const sessionId = typeof value.sessionId === 'string' && value.sessionId ? value.sessionId : `gemini-${digest(file)}`;
        const timestamp = normalizeTimestamp(value.timestamp) ?? fallback;
        addPart(groups, sessionId, {
          id: `log-${String(value.messageId ?? digest(`${timestamp}:${text}`))}`, actor, text, timestamp,
          // Prompts also appear in the session file; the same text at the same time counts once.
          dedupeKey: `${sessionId}:${timestamp}:${digest(text)}`,
        }, locator, file);
      }
      continue;
    }
    let sessionId: string | null = null;
    let sessionSummary: unknown;
    let messages: GeminiMessage[] = [];
    if (file.endsWith('.jsonl')) {
      const applied = applyGeminiLines(raw, file, warnings);
      sessionId = applied.sessionId;
      messages = applied.messages;
      quarantined += applied.quarantined;
    } else {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        sessionId = typeof parsed.sessionId === 'string' ? parsed.sessionId : null;
        sessionSummary = parsed.summary;
        messages = Array.isArray(parsed.messages) ? parsed.messages.filter((item) => item && typeof item === 'object') as GeminiMessage[] : [];
      } catch {
        quarantined += 1;
        warnings.push(`${basename(file)}: quarantined invalid Gemini CLI session JSON`);
        continue;
      }
    }
    const session = sessionId || basename(file).replace(/\.jsonl?$/, '');
    if (sessionSummary !== undefined) setGroupInfo(groups, session, { title: sessionSummary }, locator);
    for (const [index, message] of messages.entries()) {
      const actor = geminiActor(message.type);
      const text = contentText(message.content);
      if (!actor || !text.trim()) continue;
      const timestamp = normalizeTimestamp(message.timestamp) ?? fallback;
      addPart(groups, session, {
        id: typeof message.id === 'string' && message.id ? message.id : `m${index}`, actor, text, timestamp,
        dedupeKey: `${session}:${timestamp}:${digest(text)}`,
      }, locator, file);
    }
  }
  return buildRecords('gemini-cli', groups, locator, warnings, quarantined);
}

function countGemini(locator: string, sinceMs: number): number {
  return geminiFiles(locator).filter((file) => {
    if (basename(file) === 'logs.json') return false;
    try { return statSync(file).mtimeMs >= sinceMs; } catch { return false; }
  }).length;
}

// ---------------------------------------------------------------------------------------------
// Aider: .aider.chat.history.md in each repository it ran in. A session starts with
// "# aider chat started at YYYY-MM-DD HH:MM:SS" (local time); "#### " lines are the person's
// prompt, "> " lines are tool output, and the rest is the agent's answer.

export const AIDER_HISTORY_FILE = '.aider.chat.history.md';
const AIDER_SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'vendor', '.venv', 'venv', '__pycache__', 'Library', '.cache', '.Trash']);
const AIDER_MAX_DEPTH = 4;
const AIDER_MAX_DIRECTORIES = 20_000;

function aiderFiles(locator: string): string[] {
  try {
    if (statSync(locator).isFile()) return [locator];
  } catch { return []; }
  const result: string[] = [];
  let visited = 0;
  const walk = (directory: string, depth: number): void => {
    if (depth > AIDER_MAX_DEPTH || visited >= AIDER_MAX_DIRECTORIES) return;
    visited += 1;
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.isFile() && entry.name === AIDER_HISTORY_FILE) result.push(join(directory, entry.name));
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || AIDER_SKIP.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.config') continue;
      walk(join(directory, entry.name), depth + 1);
    }
  };
  walk(locator, 0);
  return result.sort();
}

const AIDER_PROBE_DIRECTORIES = 5_000;
const AIDER_PROBE_TTL_MS = 60_000;
const aiderProbeCache = new Map<string, { at: number; found: boolean }>();

/**
 * Whether a folder holds any Aider history, stopping at the first file. A code folder that
 * merely exists is not an Aider history; this keeps it from being offered as one.
 */
export function hasAiderHistory(locator: string): boolean {
  const cached = aiderProbeCache.get(locator);
  if (cached && Date.now() - cached.at < AIDER_PROBE_TTL_MS) return cached.found;
  let found = false;
  try {
    if (statSync(locator).isFile()) found = true;
    else {
      let visited = 0;
      const walk = (directory: string, depth: number): void => {
        if (found || depth > AIDER_MAX_DEPTH || visited >= AIDER_PROBE_DIRECTORIES) return;
        visited += 1;
        let entries;
        try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
        if (entries.some((entry) => entry.isFile() && entry.name === AIDER_HISTORY_FILE)) { found = true; return; }
        for (const entry of entries) {
          if (found) return;
          if (!entry.isDirectory() || AIDER_SKIP.has(entry.name)) continue;
          if (entry.name.startsWith('.') && entry.name !== '.config') continue;
          walk(join(directory, entry.name), depth + 1);
        }
      };
      walk(locator, 0);
    }
  } catch { found = false; }
  aiderProbeCache.set(locator, { at: Date.now(), found });
  return found;
}

/** Aider writes its start line in the machine's local time, without an offset. */
function aiderStart(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(value.trim());
  if (!match) return null;
  const date = new Date(`${match[1]}T${match[2]}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseAiderHistory(raw: string, lastChange: string): Array<{ start: string; end: string; messages: UntimedMessage[] }> {
  const sessions: Array<{ start: string; end: string; messages: UntimedMessage[] }> = [];
  let current: { start: string; end: string; messages: UntimedMessage[] } | null = null;
  let buffer: { actor: ParsedPart['actor']; lines: string[] } | null = null;
  const flush = (): void => {
    if (current && buffer) {
      const text = buffer.lines.join('\n').trim();
      if (text) current.messages.push({ id: `m${current.messages.length}`, actor: buffer.actor, text });
    }
    buffer = null;
  };
  for (const line of raw.split('\n')) {
    const started = /^# aider chat started at (.+)$/.exec(line);
    if (started) {
      flush();
      const start = aiderStart(started[1] ?? '');
      if (current) current.end = start ?? current.end;
      current = start ? { start, end: start, messages: [] } : null;
      if (current) sessions.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith('#### ')) {
      if (buffer?.actor !== 'human') { flush(); buffer = { actor: 'human', lines: [] }; }
      buffer!.lines.push(line.slice(5));
      continue;
    }
    if (line.startsWith('>')) { if (buffer?.actor === 'human') flush(); continue; }
    if (!line.trim() && !buffer) continue;
    if (buffer?.actor !== 'agent') { flush(); buffer = { actor: 'agent', lines: [] }; }
    buffer!.lines.push(line);
  }
  flush();
  const last = sessions.at(-1);
  if (last && new Date(lastChange).getTime() > new Date(last.start).getTime()) last.end = lastChange;
  return sessions.filter((session) => session.messages.length > 0);
}

function readAider(locator: string): ReadResult {
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  try { statSync(locator); } catch { return missing('Aider folder is missing or unreadable'); }
  const since = windowStart();
  for (const file of aiderFiles(locator)) {
    try { if (statSync(file).mtimeMs < since) continue; } catch { continue; }
    let raw: string;
    try { raw = readFileSync(file, 'utf8'); } catch {
      warnings.push(`${basename(dirname(file))}/${AIDER_HISTORY_FILE}: unreadable`);
      continue;
    }
    for (const session of parseAiderHistory(raw, fileMtimeIso(file))) {
      if (new Date(session.start).getTime() < since) continue;
      const sessionId = `aider-${digest(`${file}:${session.start}`)}`;
      for (const part of spreadMessages(session.messages, session.start, session.end)) {
        addPart(groups, sessionId, { ...part, dedupeKey: `${sessionId}:${part.id}` }, dirname(file), file);
      }
    }
  }
  return buildRecords('aider', groups, locator, warnings, 0);
}

function countAider(locator: string, sinceMs: number): number {
  let count = 0;
  for (const file of aiderFiles(locator)) {
    try { if (statSync(file).mtimeMs < sinceMs) continue; } catch { continue; }
    try {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        const started = /^# aider chat started at (.+)$/.exec(line);
        const start = started ? aiderStart(started[1] ?? '') : null;
        if (start && new Date(start).getTime() >= sinceMs) count += 1;
      }
    } catch { /* unreadable file */ }
  }
  return count;
}

// ---------------------------------------------------------------------------------------------
// Zed: threads/threads.db, table threads. data is JSON, zstd-compressed when data_type is
// 'zstd'. Version 0.2 lists { role, segments: [{ type, text }] }; 0.3 lists { User | Agent: { content } }.

function zedDatabasePath(locator: string): string {
  try {
    if (statSync(locator).isDirectory()) return join(locator, 'threads.db');
  } catch { /* fall through */ }
  return locator;
}

function zedContent(content: unknown): string {
  if (!Array.isArray(content)) return contentText(content);
  return content.map((item) => {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      if (typeof record.Text === 'string') return record.Text;
      if (typeof record.text === 'string' && (record.type === undefined || record.type === 'text')) return record.text;
    }
    return '';
  }).filter(Boolean).join('\n');
}

export function zedMessages(thread: Record<string, unknown>): UntimedMessage[] {
  const messages = Array.isArray(thread.messages) ? thread.messages : [];
  const result: UntimedMessage[] = [];
  for (const [index, item] of messages.entries()) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    let actor: ParsedPart['actor'] | null = null;
    let text = '';
    let id: unknown = record.id;
    if (record.User && typeof record.User === 'object') {
      const user = record.User as Record<string, unknown>;
      actor = 'human'; text = zedContent(user.content); id = user.id;
    } else if (record.Agent && typeof record.Agent === 'object') {
      actor = 'agent'; text = zedContent((record.Agent as Record<string, unknown>).content);
    } else if (record.role === 'user' || record.role === 'assistant') {
      if (record.is_hidden === true) continue;
      actor = record.role === 'user' ? 'human' : 'agent';
      text = Array.isArray(record.segments)
        ? record.segments.map((segment) => {
          const value = segment as Record<string, unknown> | null;
          return value && value.type === 'text' && typeof value.text === 'string' ? value.text : '';
        }).filter(Boolean).join('\n')
        : '';
    }
    if (!actor || !text.trim()) continue;
    result.push({ id: typeof id === 'string' || typeof id === 'number' ? `m${String(id)}` : `m${index}`, actor, text });
  }
  return result;
}

function readZed(locator: string): ReadResult {
  const path = zedDatabasePath(locator);
  const warnings: string[] = [];
  const groups: PartGroups = new Map();
  let quarantined = 0;
  let db: Database.Database | null = null;
  try {
    db = openReadOnly(path);
    const columns = new Set((db.prepare('PRAGMA table_info(threads)').all() as Array<{ name: string }>).map((row) => row.name));
    if (!columns.has('data') || !columns.has('updated_at')) return missing(`${basename(path)}: unsupported Zed threads database`);
    const created = columns.has('created_at') ? 'created_at' : 'NULL';
    const summary = columns.has('summary') ? 'summary' : 'NULL';
    const since = windowStart();
    const rows = db.prepare(`SELECT id, updated_at, ${created} AS created_at, ${summary} AS summary, data_type, data FROM threads`).iterate() as Iterable<{
      id: string; updated_at: string; created_at: string | null; summary: string | null; data_type: string; data: Buffer | string;
    }>;
    for (const row of rows) {
      const updated = normalizeTimestamp(row.updated_at);
      if (!updated || new Date(updated).getTime() < since) continue;
      let thread: Record<string, unknown>;
      try {
        const bytes = typeof row.data === 'string' ? Buffer.from(row.data) : row.data;
        const text = (row.data_type === 'zstd' ? zstdDecompressSync(bytes) : bytes).toString('utf8');
        thread = JSON.parse(text) as Record<string, unknown>;
      } catch {
        quarantined += 1;
        if (quarantined <= 5) warnings.push(`${basename(path)}: quarantined an unreadable Zed thread`);
        continue;
      }
      const start = normalizeTimestamp(row.created_at) ?? updated;
      for (const part of spreadMessages(zedMessages(thread), start, updated)) {
        addPart(groups, row.id, { ...part, dedupeKey: `${row.id}:${part.id}` }, path, path);
      }
      // Zed names a thread "New Thread" until it has summarised it.
      const name = [row.summary, thread.title, thread.summary].find((value) => typeof value === 'string' && value.trim() && value !== 'New Thread');
      if (groups.has(row.id)) setGroupInfo(groups, row.id, { title: name }, path);
    }
  } catch (error) {
    warnings.push(`${basename(path)}: could not read Zed threads (${errorText(error)})`);
  } finally {
    try { db?.close(); } catch { /* ignore close failure */ }
  }
  return buildRecords('zed', groups, path, warnings, quarantined);
}

function countZed(locator: string, sinceMs: number): number {
  let db: Database.Database | null = null;
  try {
    db = openReadOnly(zedDatabasePath(locator));
    const since = new Date(sinceMs).toISOString();
    return (db.prepare('SELECT COUNT(*) AS n FROM threads WHERE updated_at >= ?').get(since) as { n: number }).n;
  } catch {
    return 0;
  } finally {
    try { db?.close(); } catch { /* ignore close failure */ }
  }
}

// ---------------------------------------------------------------------------------------------

function withCount(adapter: SourceAdapter, countRecent: (locator: string, sinceMs: number) => number): SourceAdapter {
  return { ...adapter, countRecent };
}

export const cursorAdapter = withCount(createProviderAdapter(
  'cursor',
  'cursor-vscdb-1.0',
  'Reads Cursor chats from its local state database in read-only mode into redacted threads; cloud agents are not accessed.',
  readCursor,
  'Cursor state database is missing or unreadable',
), countCursor);

export const geminiCliAdapter = withCount(createProviderAdapter(
  'gemini-cli',
  'gemini-chats-1.0',
  'Reads Gemini CLI local chat files into redacted threads; cloud chats are not accessed.',
  readGemini,
  'Gemini CLI data directory is missing or unreadable',
), countGemini);

const aiderBase = withCount(createProviderAdapter(
  'aider',
  'aider-history-1.0',
  'Finds .aider.chat.history.md files in the chosen folder and reads them into redacted threads.',
  readAider,
  'Aider folder is missing or unreadable',
), countAider);

export const aiderAdapter: SourceAdapter = {
  ...aiderBase,
  preview(locator, context) {
    const preview = aiderBase.preview(locator, context);
    return { ...preview, available: preview.available && hasAiderHistory(locator) };
  },
};

export const zedAdapter = withCount(createProviderAdapter(
  'zed',
  'zed-threads-1.0',
  'Reads Zed agent threads from its local database in read-only mode into redacted threads.',
  readZed,
  'Zed threads database is missing or unreadable',
), countZed);
