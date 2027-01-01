import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { EvidencePart } from '../contracts.js';
import { emptyCoverage } from '../index/repository.js';
import { digest } from '../util/id.js';
import { redactExcerpt, redactText } from '../util/redact.js';
import type { AdapterContext, ImportedRecord, ReadResult, SourceAdapter } from './types.js';

function filesRecursively(root: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...filesRecursively(path));
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) result.push(path);
  }
  return result.sort();
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string') return item.text;
      return '';
    }).filter(Boolean).join('\n');
  }
  return '';
}

export const MAX_STORED_PARTS_PER_THREAD = 1_000;

function parseAgentFile(path: string, kind: 'claude-code' | 'codex'): { record: ImportedRecord | null; warnings: string[]; quarantined: number } {
  const raw = readFileSync(path, 'utf8');
  const warnings: string[] = [];
  const lines = raw.split('\n');
  if (raw.length > 0 && !raw.endsWith('\n')) {
    lines.pop();
    warnings.push(`${basename(path)}: ignored incomplete trailing JSONL record`);
  }
  const parts: EvidencePart[] = [];
  let sessionId = '';
  let title = '';
  let quarantined = 0;
  let omitted = 0;
  let latestTimestamp = '';
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      const value = JSON.parse(line) as Record<string, unknown>;
      const payload = value.payload && typeof value.payload === 'object' ? value.payload as Record<string, unknown> : null;
      const message = value.message && typeof value.message === 'object' ? value.message as Record<string, unknown> : null;
      const timestamp = typeof value.timestamp === 'string' ? value.timestamp : new Date(0).toISOString();
      if (typeof value.sessionId === 'string') sessionId = value.sessionId;
      if (value.type === 'session_meta' && payload && typeof payload.id === 'string') sessionId = payload.id;
      let role = '';
      let text = '';
      if (kind === 'claude-code' && message) {
        role = typeof message.role === 'string' ? message.role : String(value.type ?? '');
        text = contentText(message.content);
      } else if (kind === 'codex' && payload && payload.type === 'message') {
        role = typeof payload.role === 'string' ? payload.role : 'unknown';
        text = contentText(payload.content);
      } else if (value.type === 'user' || value.type === 'assistant') {
        role = value.type;
        text = contentText(value.content);
      }
      if (!text) continue;
      const actor = role === 'user' ? 'human' : role === 'assistant' ? 'agent' : 'unknown';
      if (!title && actor === 'human') title = text.replace(/\s+/g, ' ').slice(0, 100);
      const iso = new Date(timestamp).toISOString();
      if (iso > latestTimestamp) latestTimestamp = iso;
      if (parts.length >= MAX_STORED_PARTS_PER_THREAD) { omitted += 1; continue; }
      parts.push({ id: `line-${index + 1}`, timestamp: iso, actor, text: redactText(text) });
    } catch {
      quarantined += 1;
      warnings.push(`${basename(path)}:${index + 1}: quarantined unsupported JSONL record`);
    }
  }
  if (parts.length === 0) return { record: null, warnings, quarantined };
  if (omitted > 0) warnings.push(`${basename(path)}: stored first ${MAX_STORED_PARTS_PER_THREAD} snippets; ${omitted} later snippets omitted from the index (original file is unchanged)`);
  const timestamps = parts.map((part) => part.timestamp).sort();
  const first = timestamps[0] ?? new Date(0).toISOString();
  const last = latestTimestamp || timestamps.at(-1) || first;
  const nativeId = sessionId || digest(path);
  const combined = parts.map((part) => part.text).join('\n');
  const issue = /\b[A-Z][A-Z0-9]+-\d+\b/.exec(combined)?.[0] ?? null;
  return {
    record: {
      nativeId, timestamp: first, endTimestamp: last, actor: 'local-user', locator: `${path}#${nativeId}`,
      title: title || `${kind} session ${nativeId.slice(0, 8)}`, excerpt: redactExcerpt(combined),
      evidenceType: 'agent-thread', issue, parts,
      metadata: { parser: kind, file: basename(path), eventCount: parts.length, omittedSnippets: omitted, maxStoredSnippetChars: 4_000 },
    }, warnings, quarantined,
  };
}

function read(root: string, kind: 'claude-code' | 'codex'): ReadResult {
  const records: ImportedRecord[] = [];
  const warnings: string[] = [];
  let quarantined = 0;
  for (const file of filesRecursively(root)) {
    const parsed = parseAgentFile(file, kind);
    warnings.push(...parsed.warnings);
    quarantined += parsed.quarantined;
    if (parsed.record) records.push(parsed.record);
  }
  const times = records.map((record) => record.timestamp).sort();
  return {
    records, nextCursor: null,
    coverage: {
      ...emptyCoverage(), first: times[0] ?? null, last: times.at(-1) ?? null, records: records.length,
      warnings, quarantined, partial: warnings.length > 0,
    },
  };
}

function adapter(kind: 'claude-code' | 'codex'): SourceAdapter {
  return {
    type: kind, parserVersion: kind === 'claude-code' ? 'claude-jsonl-2.x-tested' : 'codex-jsonl-0.x-tested',
    detect: (locator) => statSync(locator).isDirectory(),
    preview: (locator) => ({ available: statSync(locator).isDirectory(), summary: `Reads local ${kind} JSONL history recursively; cloud-only chats are not accessed.`, wouldAccess: [locator] }),
    readSince: (locator) => read(locator, kind),
    resolveEvidence(locator, nativeId) {
      for (const file of filesRecursively(locator)) {
        const parsed = parseAgentFile(file, kind);
        if (parsed.record?.nativeId === nativeId) return parsed.record;
      }
      return null;
    },
    health(locator) {
      try { return { available: statSync(locator).isDirectory(), error: null }; }
      catch { return { available: false, error: `${kind} history directory is missing or unreadable` }; }
    },
  };
}

export const claudeCodeAdapter = adapter('claude-code');
export const codexAdapter = adapter('codex');
