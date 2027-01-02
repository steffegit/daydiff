import Database from 'better-sqlite3';
import { mkdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { inferHumanWindows } from '../src/time/engine.js';
import { aiderAdapter, cursorAdapter, geminiCliAdapter, parseAiderHistory, zedAdapter, zedMessages } from '../src/sources/editorAgents.js';
import { cleanupTemp, tempDir, writeFile } from './helpers.js';

afterEach(() => cleanupTemp());

const context = { timezone: 'UTC' };
const DAY = 24 * 3600 * 1000;
/** Fixture times sit two days back, inside the readers' 120-day window. */
const base = Math.floor((Date.now() - 2 * DAY) / 60_000) * 60_000;
const at = (minutes: number): string => new Date(base + minutes * 60_000).toISOString();

describe('Cursor reader', () => {
  function cursorDb(): string {
    const dir = tempDir();
    const path = join(dir, 'state.vscdb');
    const db = new Database(path);
    db.exec('CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
    const put = db.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)');
    put.run('composerData:c1', JSON.stringify({
      composerId: 'c1', name: 'Fix login', createdAt: base, lastUpdatedAt: base + 40 * 60_000,
      fullConversationHeadersOnly: [{ bubbleId: 'b1', type: 1 }, { bubbleId: 'b2', type: 2 }, { bubbleId: 'b3', type: 1 }],
    }));
    put.run('bubbleId:c1:b1', JSON.stringify({ type: 1, text: 'Fix the login redirect for PORTAL-12', createdAt: at(0) }));
    put.run('bubbleId:c1:b2', JSON.stringify({ type: 2, text: 'Updated the redirect guard.', createdAt: at(5) }));
    put.run('bubbleId:c1:b3', JSON.stringify({ type: 1, text: 'Now add a test', createdAt: at(30) }));
    // A chat last touched a year ago is outside the window.
    put.run('composerData:old', JSON.stringify({
      composerId: 'old', createdAt: base - 365 * DAY, lastUpdatedAt: base - 365 * DAY,
      conversation: [{ type: 1, text: 'old question', bubbleId: 'x' }],
    }));
    put.run('composerData:bad', '{not json');
    put.run('composerData:empty', null);
    // Recent Cursor builds leave the header list empty and keep the messages under the chat id.
    put.run('composerData:c2', JSON.stringify({ composerId: 'c2', createdAt: base + 60 * 60_000, lastUpdatedAt: base + 90 * 60_000, fullConversationHeadersOnly: [] }));
    put.run('bubbleId:c2:z', JSON.stringify({ type: 2, text: 'Here is the plan.', createdAt: at(62) }));
    put.run('bubbleId:c2:a', JSON.stringify({ type: 1, text: 'Plan the migration', createdAt: at(60) }));
    put.run('bubbleId:c2:q', JSON.stringify({ type: 2, text: '', createdAt: at(63) }));
    db.close();
    return path;
  }

  it('reads chats from state.vscdb into threads with the issue key and real message times', () => {
    const path = cursorDb();
    const result = cursorAdapter.readSince(path, context);
    expect(result.records).toHaveLength(2);
    const record = result.records.find((item) => item.nativeId === 'c1')!;
    expect(record.nativeId).toBe('c1');
    expect(record.issue).toBe('PORTAL-12');
    expect(record.title).toBe('Fix login');
    expect(record.parts?.map((part) => part.actor)).toEqual(['human', 'agent', 'human']);
    expect(record.parts?.[2]?.timestamp).toBe(at(30));
    expect(result.coverage.quarantined).toBe(1);
    expect(result.records.find((item) => item.nativeId === 'c2')?.parts?.map((part) => part.text)).toEqual(['Plan the migration', 'Here is the plan.']);
    expect(cursorAdapter.countRecent?.(path, base - DAY)).toBe(2);
  });

  it('accepts the globalStorage folder as the locator', () => {
    const path = cursorDb();
    expect(cursorAdapter.readSince(join(path, '..'), context).records).toHaveLength(2);
  });
});

describe('Gemini CLI reader', () => {
  it('reads JSON and JSONL chat files and counts a prompt in logs.json once', () => {
    const root = tempDir();
    const project = join(root, 'tmp', 'abc123');
    writeFile(join(project, 'chats', 'session-2027-one.json'), JSON.stringify({
      sessionId: 's1', projectHash: 'abc123', startTime: at(0), lastUpdated: at(20),
      messages: [
        { id: 'm1', timestamp: at(0), type: 'user', content: 'Refactor the billing export BILL-7' },
        { id: 'm2', timestamp: at(2), type: 'gemini', content: [{ text: 'Done.' }] },
        { id: 'm3', timestamp: at(3), type: 'info', content: 'Model switched' },
        { id: 'm4', timestamp: at(20), type: 'user', content: [{ text: 'Thanks' }] },
      ],
    }));
    writeFile(join(project, 'logs.json'), JSON.stringify([
      { sessionId: 's1', messageId: 0, type: 'user', message: 'Refactor the billing export BILL-7', timestamp: at(0) },
    ]));
    writeFile(join(project, 'chats', 'session-2027-two.jsonl'), [
      JSON.stringify({ sessionId: 's2', projectHash: 'abc123', startTime: at(60) }),
      JSON.stringify({ id: 'a', timestamp: at(60), type: 'user', content: 'first try' }),
      JSON.stringify({ id: 'b', timestamp: at(61), type: 'gemini', content: 'answer' }),
      JSON.stringify({ $rewindTo: 'a' }),
      JSON.stringify({ id: 'c', timestamp: at(62), type: 'user', content: 'second try' }),
      '',
    ].join('\n'));
    const result = geminiCliAdapter.readSince(join(root, 'tmp'), context);
    const byId = new Map(result.records.map((record) => [record.nativeId, record]));
    expect(byId.get('s1')?.parts?.map((part) => part.text)).toEqual(['Refactor the billing export BILL-7', 'Done.', 'Thanks']);
    expect(byId.get('s1')?.issue).toBe('BILL-7');
    expect(byId.get('s2')?.parts?.map((part) => part.text)).toEqual(['second try']);
    expect(geminiCliAdapter.countRecent?.(join(root, 'tmp'), base - DAY)).toBe(2);
  });
});

function localStamp(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

describe('Aider reader', () => {
  const history = (): string => [
    `# aider chat started at ${localStamp(at(0))}`,
    '',
    '> Aider v0.80.0',
    '> Main model: some-model',
    '',
    '#### Add retries to the upload client',
    '#### for SYNC-3',
    '',
    'I added a retry loop with backoff.',
    '',
    '> Applied edit to upload.ts',
    '',
    '#### Also log failures',
    '',
    'Done, failures are logged.',
    '',
    `# aider chat started at ${localStamp(at(300))}`,
    '',
    '#### Rename the module',
    '',
  ].join('\n');

  it('splits sessions, joins multi-line prompts and skips tool output', () => {
    const sessions = parseAiderHistory(history(), at(320));
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.messages.map((message) => [message.actor, message.text])).toEqual([
      ['human', 'Add retries to the upload client\nfor SYNC-3'],
      ['agent', 'I added a retry loop with backoff.'],
      ['human', 'Also log failures'],
      ['agent', 'Done, failures are logged.'],
    ]);
    expect(sessions[0]?.start).toBe(at(0));
    expect(sessions[0]?.end).toBe(at(300));
    expect(sessions[1]?.end).toBe(at(320));
  });

  it('finds history files in a code folder and skips dependency folders', () => {
    const root = tempDir();
    const file = writeFile(join(root, 'portal', '.aider.chat.history.md'), history());
    utimesSync(file, new Date(at(320)), new Date(at(320)));
    writeFile(join(root, 'portal', 'node_modules', 'pkg', '.aider.chat.history.md'), history());
    const result = aiderAdapter.readSince(root, context);
    expect(result.records).toHaveLength(2);
    expect(result.records.some((record) => record.issue === 'SYNC-3')).toBe(true);
    expect(aiderAdapter.countRecent?.(root, base - DAY)).toBe(2);
  });

  it('proposes no time when a session is too long to guess message times', () => {
    const root = tempDir();
    const long = [
      `# aider chat started at ${localStamp(at(0))}`,
      '#### one', 'answer', '#### two', 'answer',
      `# aider chat started at ${localStamp(at(600))}`,
      '#### later', '',
    ].join('\n');
    writeFile(join(root, 'repo', '.aider.chat.history.md'), long);
    const first = aiderAdapter.readSince(root, context).records.find((record) => record.title === 'one');
    expect(first).toBeDefined();
    expect(new Set(first?.parts?.map((part) => part.timestamp))).toEqual(new Set([at(0)]));
    expect(inferHumanWindows(first?.parts ?? [], 'UTC', 15)).toEqual([]);
  });
});

describe('Zed reader', () => {
  function zedDb(): string {
    const dir = join(tempDir(), 'threads');
    mkdirSync(dir, { recursive: true });
    const db = new Database(join(dir, 'threads.db'));
    db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, summary TEXT NOT NULL, updated_at TEXT NOT NULL, data_type TEXT NOT NULL, data BLOB NOT NULL, parent_id TEXT, folder_paths TEXT, folder_paths_order TEXT, created_at TEXT)');
    const put = db.prepare('INSERT INTO threads (id, summary, updated_at, data_type, data, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    put.run('t-new', 'Cache', at(30), 'zstd', zstdCompressSync(Buffer.from(JSON.stringify({
      version: '0.3.0', title: 'Cache',
      messages: [
        { User: { id: 'u1', content: [{ Text: 'Add a cache for CACHE-9' }, { Mention: { uri: 'file:///x' } }] } },
        { Agent: { content: [{ Thinking: { text: 'hmm' } }, { Text: 'Added an LRU cache.' }, { ToolUse: { name: 'edit' } }] } },
        { User: { id: 'u2', content: [{ Text: 'Ship it' }] } },
      ],
    }))), at(0));
    put.run('t-old', 'Old', at(90), 'json', Buffer.from(JSON.stringify({
      version: '0.2.0', summary: 'Old',
      messages: [
        { id: 0, role: 'user', segments: [{ type: 'text', text: 'Explain this' }], is_hidden: false },
        { id: 1, role: 'assistant', segments: [{ type: 'thinking', text: 'hidden' }, { type: 'text', text: 'It parses input.' }], is_hidden: false },
        { id: 2, role: 'user', segments: [{ type: 'text', text: 'context dump' }], is_hidden: true },
      ],
    })), at(80));
    put.run('t-broken', 'Broken', at(10), 'zstd', Buffer.from('not zstd'), at(0));
    db.close();
    return dir;
  }

  it('reads both thread versions, spreads times over a short thread and skips hidden parts', () => {
    const dir = zedDb();
    const result = zedAdapter.readSince(dir, context);
    const byId = new Map(result.records.map((record) => [record.nativeId, record]));
    const cache = byId.get('t-new');
    expect(cache?.parts?.map((part) => part.text)).toEqual(['Add a cache for CACHE-9', 'Added an LRU cache.', 'Ship it']);
    expect(cache?.parts?.map((part) => part.timestamp)).toEqual([at(0), at(15), at(30)]);
    expect(cache?.issue).toBe('CACHE-9');
    expect(cache?.title).toBe('Cache');
    expect(byId.get('t-old')?.title).toBe('Old');
    expect(byId.get('t-old')?.parts?.map((part) => part.text)).toEqual(['Explain this', 'It parses input.']);
    expect(result.coverage.quarantined).toBe(1);
    expect(zedAdapter.countRecent?.(dir, base - DAY)).toBe(3);
  });

  it('ignores messages with nothing to show', () => {
    expect(zedMessages({ messages: [{ Agent: { content: [{ ToolUse: {} }] } }, null, 'x'] })).toEqual([]);
  });
});
