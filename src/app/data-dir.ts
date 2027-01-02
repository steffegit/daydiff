import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const memoryDirs = new Map<string, string>();

/**
 * A private folder next to the database for files Daydiff downloads itself (calendars, pull
 * requests). An in-memory database gets a temporary folder instead.
 */
export function dataDirectory(dbPath: string | null, name: string): string {
  let directory: string;
  if (dbPath) directory = join(dirname(dbPath), name);
  else {
    directory = memoryDirs.get(name) ?? mkdtempSync(join(tmpdir(), `daydiff-${name}-`));
    memoryDirs.set(name, directory);
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return realpathSync(directory);
}
