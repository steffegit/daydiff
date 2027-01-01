import Database from 'better-sqlite3';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Sqlite = Database.Database;

const WAL_SIZE_LIMIT_BYTES = 64 * 1024 * 1024;
const MMAP_SIZE_BYTES = 256 * 1024 * 1024;

function migrationsDirectory(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, '../../migrations'), resolve(here, '../../../migrations'), resolve(process.cwd(), 'migrations')];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('Cannot locate SQLite migrations');
  return found;
}

export function openDatabase(path: string): Sqlite {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    try { chmodSync(dirname(path), 0o700); } catch { /* best effort on non-POSIX filesystems */ }
  }
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  const existingTables = (db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table'").get() as { count: number }).count;
  // Must be set before WAL/tables on a new database; existing databases are converted by `daydiff compact --vacuum`.
  if (existingTables === 0) db.pragma('auto_vacuum = INCREMENTAL');
  db.pragma('journal_mode = WAL');
  // WAL + NORMAL keeps transactions atomic and corruption-safe; only the last
  // committed transactions can roll back after a power loss/OS crash.
  // Set DAYDIFF_SQLITE_SYNC=FULL for fsync-per-commit durability.
  const syncMode = process.env.DAYDIFF_SQLITE_SYNC?.trim().toUpperCase() === 'FULL' ? 'FULL' : 'NORMAL';
  db.pragma(`synchronous = ${syncMode}`);
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -16000');
  db.pragma('wal_autocheckpoint = 1000');
  db.pragma(`journal_size_limit = ${WAL_SIZE_LIMIT_BYTES}`);
  if (path !== ':memory:') {
    try { db.pragma(`mmap_size = ${MMAP_SIZE_BYTES}`); } catch { /* mmap unsupported on some filesystems */ }
  }
  const directory = migrationsDirectory();
  const hasMigrationTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
  if (!hasMigrationTable) db.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set((db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map((row) => row.version));
  const files = readdirSync(directory).filter((file) => /^\d+_.*\.sql$/.test(file)).sort();
  for (const file of files) {
    const version = Number(file.slice(0, file.indexOf('_')));
    if (applied.has(version)) continue;
    const sql = readFileSync(join(directory, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString());
    })();
  }
  // Recommended by SQLite: refresh planner statistics when a connection opens
  // and periodically for long-lived connections (bounded automatically in 3.46+).
  try { db.pragma('optimize(0x10002)'); } catch { /* optimize is best-effort */ }
  if (path !== ':memory:') {
    try { chmodSync(path, 0o600); } catch { /* best effort */ }
  }
  return db;
}
