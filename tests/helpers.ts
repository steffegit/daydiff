import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DaydiffService } from '../src/app/service.js';

export const NOW = '2027-01-11T07:55:00.000Z';
export const WORK_DATE = '2027-01-08';

const directories: string[] = [];

export function tempDir(prefix = 'daydiff-test-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

export function cleanupTemp(): void {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
}

export function writeFile(path: string, content: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
  return path;
}

export function makeService(clock = NOW, dbPath = ':memory:'): DaydiffService {
  return new DaydiffService({ dbPath, clock: () => clock });
}

export function createWorkProfile(service: DaydiffService, root: string, overrides: Partial<Parameters<DaydiffService['initProfile']>[0]> = {}): void {
  service.initProfile({
    id: 'work', timezone: 'Europe/Bucharest', locale: 'en', authorizedRoots: [root],
    clientBoundary: 'Northwind', exclusions: ['personal'], ...overrides,
  });
}

export function fixturesRoot(): string {
  return resolve(process.cwd(), 'fixtures', 'demo');
}
