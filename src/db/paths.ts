import Database from 'better-sqlite3';
import { chmodSync, constants, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const DATA_DIRECTORY_NAME = '.daydiff';
export const DATABASE_FILE_NAME = 'daydiff.sqlite';
export const LEGACY_DIRECTORY_NAME = '.daydiff';

export interface DatabasePathOptions {
  /** Explicit --db style override. Takes precedence over DAYDIFF_DB and the canonical path. */
  explicit?: string | undefined;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export interface ResolvedDatabasePath {
  path: string;
  source: 'explicit' | 'env' | 'canonical' | 'legacy';
  /** Set when an existing cwd .daydiff/daydiff.sqlite was migrated into the canonical path. */
  migratedFrom?: string;
  /** Set when migration failed and Daydiff safely fell back to the legacy database file. */
  warning?: string;
}

function homeDirectory(env: NodeJS.ProcessEnv): string {
  const fromEnv = env.HOME?.trim() || env.USERPROFILE?.trim();
  return fromEnv || homedir();
}

/** Owner-only per-computer data directory: ~/.daydiff on every platform. */
export function daydiffDataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return join(homeDirectory(env), DATA_DIRECTORY_NAME);
}

/** Canonical per-computer database path used by CLI, desktop, MCP and normal app commands. */
export function canonicalDatabasePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(daydiffDataDirectory(env), DATABASE_FILE_NAME);
}

/** Previous default: .daydiff/daydiff.sqlite relative to the current working directory. */
export function legacyDatabasePath(cwd: string = process.cwd()): string {
  return resolve(cwd, LEGACY_DIRECTORY_NAME, DATABASE_FILE_NAME);
}

function migrateDatabaseFile(legacyPath: string, canonicalPath: string): void {
  const directory = dirname(canonicalPath);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* best effort on non-POSIX filesystems */ }
  const temporary = `${canonicalPath}.migrate-${process.pid}-${Date.now()}`;
  const source = new Database(legacyPath);
  try {
    source.pragma('busy_timeout = 5000');
    // VACUUM INTO creates a consistent standalone snapshot including committed WAL content.
    source.exec(`VACUUM INTO '${temporary.replaceAll("'", "''")}'`);
  } finally {
    source.close();
  }
  try {
    try { chmodSync(temporary, 0o600); } catch { /* best effort */ }
    // COPYFILE_EXCL prevents overwriting a canonical database created concurrently.
    copyFileSync(temporary, canonicalPath, constants.COPYFILE_EXCL);
    try { chmodSync(canonicalPath, 0o600); } catch { /* best effort */ }
  } finally {
    rmSync(temporary, { force: true });
  }
}

/**
 * Resolve the SQLite database path.
 *
 * Precedence:
 * 1. explicit --db option
 * 2. DAYDIFF_DB environment variable
 * 3. canonical ~/.daydiff/daydiff.sqlite
 * 4. safe migration/fallback from an existing cwd .daydiff/daydiff.sqlite when the
 *    canonical database does not exist yet. The legacy file is left untouched as a backup.
 */
export function resolveDatabasePath(options: DatabasePathOptions = {}): ResolvedDatabasePath {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const explicit = options.explicit?.trim();
  if (explicit) return { path: resolve(cwd, explicit), source: 'explicit' };
  const envDb = env.DAYDIFF_DB?.trim();
  if (envDb) return { path: resolve(cwd, envDb), source: 'env' };

  const canonical = canonicalDatabasePath(env);
  const legacy = legacyDatabasePath(cwd);
  if (canonical !== legacy && !existsSync(canonical) && existsSync(legacy)) {
    try {
      migrateDatabaseFile(legacy, canonical);
      return { path: canonical, source: 'canonical', migratedFrom: legacy };
    } catch (error) {
      if (existsSync(canonical)) return { path: canonical, source: 'canonical' };
      const message = error instanceof Error ? error.message : 'unknown migration error';
      return {
        path: legacy,
        source: 'legacy',
        warning: `could not migrate ${legacy} to ${canonical} (${message}); continuing with ${legacy}.`,
      };
    }
  }
  return { path: canonical, source: 'canonical' };
}
