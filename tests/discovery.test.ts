import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanupTemp, createWorkProfile, makeService, tempDir, writeFile } from './helpers.js';

afterEach(() => {
  vi.unstubAllEnvs();
  cleanupTemp();
});

const history = '# aider chat started at 2027-01-08 09:00:00\n\n#### Fix the export\n\nDone.\n';

describe('source suggestions', () => {
  it('offers only folders that hold history, each once, and none already added', () => {
    const home = tempDir();
    vi.stubEnv('HOME', home);
    vi.stubEnv('USERPROFILE', home);
    writeFile(join(home, 'Developer', 'portal', '.aider.chat.history.md'), history);
    mkdirSync(join(home, 'Projects', 'empty'), { recursive: true });
    mkdirSync(join(home, 'code'), { recursive: true });
    const service = makeService();
    try {
      createWorkProfile(service, home);
      const aider = () => service.discoverSources('work').filter((candidate) => candidate.type === 'aider');
      expect(aider()).toEqual([expect.objectContaining({ locator: join(home, 'Developer'), displayPath: '~/Developer', available: true })]);
      expect(service.discoverSources('work').every((candidate) => candidate.available)).toBe(true);

      // The provider page agrees: an empty code folder is not an Aider history.
      const provider = service.providerCatalog('work').providers.find((item) => item.id === 'aider')!;
      expect(provider.candidates.filter((candidate) => candidate.available).map((candidate) => candidate.path)).toEqual([join(home, 'Developer')]);

      service.importProvider('work', 'aider', { consent: true, locator: join(home, 'Developer') });
      expect(aider()).toEqual([]);
    } finally { service.close(); }
  });
});
