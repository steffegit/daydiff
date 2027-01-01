import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DaydiffService } from '../src/app/service.js';
import { canonicalDatabasePath, daydiffDataDirectory, legacyDatabasePath, resolveDatabasePath } from '../src/db/paths.js';
import { cleanupTemp, tempDir } from './helpers.js';

afterEach(cleanupTemp);

describe('canonical per-computer database path', () => {
  it('resolves ~/.daydiff/daydiff.sqlite by default and honors explicit overrides', () => {
    const home = tempDir('daydiff-home-');
    const cwd = tempDir('daydiff-cwd-');
    const env = { HOME: home, USERPROFILE: home };
    expect(daydiffDataDirectory(env)).toBe(join(home, '.daydiff'));
    expect(canonicalDatabasePath(env)).toBe(join(home, '.daydiff', 'daydiff.sqlite'));
    expect(resolveDatabasePath({ env, cwd })).toEqual({
      path: join(home, '.daydiff', 'daydiff.sqlite'),
      source: 'canonical',
    });

    expect(resolveDatabasePath({ explicit: 'custom/override.sqlite', env, cwd })).toEqual({
      path: join(cwd, 'custom', 'override.sqlite'),
      source: 'explicit',
    });
    expect(resolveDatabasePath({ env: { ...env, DAYDIFF_DB: join(cwd, 'env.sqlite') }, cwd })).toEqual({
      path: join(cwd, 'env.sqlite'),
      source: 'env',
    });
  });

  it('migrates an existing cwd .daydiff/daydiff.sqlite into the canonical path with owner-only permissions', () => {
    const home = tempDir('daydiff-home-');
    const cwd = tempDir('daydiff-cwd-');
    const legacy = legacyDatabasePath(cwd);
    mkdirSync(join(cwd, '.daydiff'), { recursive: true });
    const seeded = new DaydiffService({ dbPath: legacy });
    seeded.initProfile({ id: 'legacy-work', timezone: 'Europe/Bucharest', authorizedRoots: [cwd] });
    seeded.close();
    expect(existsSync(legacy)).toBe(true);

    const resolved = resolveDatabasePath({ env: { HOME: home, USERPROFILE: home }, cwd });
    const canonical = join(home, '.daydiff', 'daydiff.sqlite');
    expect(resolved).toEqual({ path: canonical, source: 'canonical', migratedFrom: legacy });
    expect(existsSync(canonical)).toBe(true);
    expect(existsSync(legacy)).toBe(true);

    const migrated = new DaydiffService({ dbPath: canonical });
    try {
      expect(migrated.repo.listProfiles().map((profile) => profile.id)).toEqual(['legacy-work']);
    } finally {
      migrated.close();
    }

    if (process.platform !== 'win32') {
      expect(statSync(join(home, '.daydiff')).mode & 0o777).toBe(0o700);
      expect(statSync(canonical).mode & 0o777).toBe(0o600);
    }
  });

  it('keeps an existing canonical database authoritative over a legacy file', () => {
    const home = tempDir('daydiff-home-');
    const cwd = tempDir('daydiff-cwd-');
    const canonical = join(home, '.daydiff', 'daydiff.sqlite');
    const legacy = legacyDatabasePath(cwd);
    mkdirSync(join(cwd, '.daydiff'), { recursive: true });
    const canonicalService = new DaydiffService({ dbPath: canonical });
    canonicalService.initProfile({ id: 'canonical', timezone: 'Europe/Bucharest', authorizedRoots: [cwd] });
    canonicalService.close();
    const legacyService = new DaydiffService({ dbPath: legacy });
    legacyService.initProfile({ id: 'legacy', timezone: 'Europe/Bucharest', authorizedRoots: [cwd] });
    legacyService.close();

    const resolved = resolveDatabasePath({ env: { HOME: home, USERPROFILE: home }, cwd });
    expect(resolved).toEqual({ path: canonical, source: 'canonical' });
    const opened = new DaydiffService({ dbPath: resolved.path });
    try {
      expect(opened.repo.listProfiles().map((profile) => profile.id)).toEqual(['canonical']);
    } finally {
      opened.close();
    }
  });

  it('falls back safely to the legacy path when migration fails', () => {
    const home = tempDir('daydiff-home-');
    const cwd = tempDir('daydiff-cwd-');
    const legacy = legacyDatabasePath(cwd);
    mkdirSync(join(cwd, '.daydiff'), { recursive: true });
    writeFileSync(legacy, 'not a sqlite database', 'utf8');

    const resolved = resolveDatabasePath({ env: { HOME: home, USERPROFILE: home }, cwd });
    expect(resolved.path).toBe(legacy);
    expect(resolved.source).toBe('legacy');
    expect(resolved.warning).toMatch(/could not migrate/i);
    expect(existsSync(join(home, '.daydiff', 'daydiff.sqlite'))).toBe(false);
  });

  it('does not migrate a legacy database when DAYDIFF_DB or --db is set', () => {
    const home = tempDir('daydiff-home-');
    const cwd = tempDir('daydiff-cwd-');
    const legacy = legacyDatabasePath(cwd);
    mkdirSync(join(cwd, '.daydiff'), { recursive: true });
    writeFileSync(legacy, 'legacy placeholder', 'utf8');
    const explicit = join(cwd, 'explicit.sqlite');
    expect(resolveDatabasePath({ explicit, env: { HOME: home, USERPROFILE: home }, cwd })).toEqual({
      path: explicit,
      source: 'explicit',
    });
    expect(existsSync(join(home, '.daydiff', 'daydiff.sqlite'))).toBe(false);
  });
});
