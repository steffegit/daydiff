import { existsSync, statSync } from 'node:fs';
import type { Sqlite } from './database.js';

export interface TableStorageStats {
  table: string;
  rows: number;
  bytes: number | null;
}

export interface ProfileStorageStats {
  profileId: string;
  evidence: number;
  activities: number;
  timeEntries: number;
  allocations: number;
  reports: number;
  selections: number;
  jiraDeliveries: number;
}

export interface StorageStats {
  schemaVersion: '1.0.0';
  path: string | null;
  exists: boolean;
  totalBytes: number;
  databaseBytes: number;
  walBytes: number;
  shmBytes: number;
  pageSize: number;
  pageCount: number;
  freelistPages: number;
  journalMode: string;
  synchronous: number;
  autoVacuum: number;
  tables: TableStorageStats[];
  profiles: ProfileStorageStats[];
  notes: string[];
}

function fileSize(path: string): number {
  try { return existsSync(path) ? statSync(path).size : 0; } catch { return 0; }
}

function pragmaNumber(db: Sqlite, name: string): number {
  try { return Number(db.pragma(name, { simple: true }) ?? 0); } catch { return 0; }
}

function pragmaString(db: Sqlite, name: string): string {
  try { return String(db.pragma(name, { simple: true }) ?? ''); } catch { return ''; }
}

function count(db: Sqlite, table: string, where = '', ...params: unknown[]): number {
  try {
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table} ${where}`).get(...params) as { count: number };
    return row.count;
  } catch { return 0; }
}

export function databaseStorageStats(db: Sqlite, path: string | null): StorageStats {
  const pageSize = pragmaNumber(db, 'page_size');
  const pageCount = pragmaNumber(db, 'page_count');
  const freelistPages = pragmaNumber(db, 'freelist_count');
  const databaseBytes = path ? fileSize(path) : pageSize * pageCount;
  const walBytes = path ? fileSize(`${path}-wal`) : 0;
  const shmBytes = path ? fileSize(`${path}-shm`) : 0;
  const tableNames = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map((row) => row.name);
  const bytesByTable = new Map<string, number>();
  try {
    const rows = db.prepare("SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name").all() as Array<{ name: string; bytes: number }>;
    for (const row of rows) bytesByTable.set(row.name, row.bytes);
  } catch { /* dbstat may not be compiled in on every SQLite build */ }
  const tables: TableStorageStats[] = tableNames.map((table) => ({
    table, rows: count(db, `"${table.replaceAll('"', '""')}"`), bytes: bytesByTable.get(table) ?? null,
  }));
  const profiles = (db.prepare('SELECT id FROM profiles ORDER BY id').all() as Array<{ id: string }>).map((row) => ({
    profileId: row.id,
    evidence: count(db, 'evidence', 'WHERE profile_id=?', row.id),
    activities: count(db, 'activities', 'WHERE profile_id=?', row.id),
    timeEntries: count(db, 'time_entries t JOIN activities a ON a.id=t.activity_id', 'WHERE a.profile_id=?', row.id),
    allocations: count(db, 'allocations', 'WHERE profile_id=?', row.id),
    reports: count(db, 'reports', 'WHERE profile_id=?', row.id),
    selections: count(db, 'selections', 'WHERE profile_id=?', row.id),
    jiraDeliveries: count(db, 'jira_deliveries', 'WHERE profile_id=?', row.id),
  }));
  const notes: string[] = [
    'Daydiff stores redacted excerpts, reviewed activity metadata, time/policy rows, reports and delivery journals — not original transcripts.',
    'Agent snippets are capped per thread; original source files remain the full record and are never deleted.',
    'WAL is bounded by auto-checkpoint and journal_size_limit; the Jira worklog journal and old reports remain until user retention/cleanup.',
  ];
  if (freelistPages > 0) notes.push(`${freelistPages} free pages can be reclaimed with "daydiff compact --vacuum".`);
  return {
    schemaVersion: '1.0.0', path, exists: path ? existsSync(path) : true, totalBytes: databaseBytes + walBytes + shmBytes,
    databaseBytes, walBytes, shmBytes, pageSize, pageCount, freelistPages,
    journalMode: pragmaString(db, 'journal_mode'), synchronous: pragmaNumber(db, 'synchronous'),
    autoVacuum: pragmaNumber(db, 'auto_vacuum'), tables, profiles, notes,
  };
}

export function optimizeDatabase(db: Sqlite): void {
  try { db.pragma('optimize'); } catch { /* best effort */ }
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* busy checkpoint is harmless */ }
}

export function compactDatabase(db: Sqlite, path: string | null, options: { vacuum?: boolean } = {}): { before: StorageStats; after: StorageStats; vacuumed: boolean; optimized: boolean } {
  const before = databaseStorageStats(db, path);
  optimizeDatabase(db);
  let vacuumed = false;
  if (options.vacuum) {
    // Switching auto_vacuum requires VACUUM; this also reclaims free pages.
    db.pragma('auto_vacuum = INCREMENTAL');
    db.exec('VACUUM');
    vacuumed = true;
    optimizeDatabase(db);
  } else {
    try { db.pragma('incremental_vacuum'); } catch { /* only meaningful for incremental auto_vacuum */ }
  }
  const after = databaseStorageStats(db, path);
  return { before, after, vacuumed, optimized: true };
}
