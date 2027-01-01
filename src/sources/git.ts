import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { emptyCoverage } from '../index/repository.js';
import { redactExcerpt } from '../util/redact.js';
import type { ImportedRecord, ReadResult, SourceAdapter } from './types.js';

function commits(locator: string): ImportedRecord[] {
  const result = spawnSync('git', ['-C', locator, 'log', '--no-show-signature', '--format=%H%x1f%cI%x1f%s%x1e'], {
    encoding: 'utf8', shell: false, timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error('Git metadata is unavailable; repository was not modified');
  return result.stdout.split('\x1e').flatMap((chunk): ImportedRecord[] => {
    const [hash, timestamp, title] = chunk.trim().split('\x1f');
    if (!hash || !timestamp || !title) return [];
    return [{
      nativeId: hash, timestamp: new Date(timestamp).toISOString(), locator: `${locator}#commit-${hash}`,
      title, excerpt: redactExcerpt(title), evidenceType: 'git-commit', status: 'implemented',
      issue: /\b[A-Z][A-Z0-9]+-\d+\b/.exec(title)?.[0] ?? null,
      parts: [{ id: `commit-${hash}`, timestamp: new Date(timestamp).toISOString(), actor: 'human', text: title }],
      metadata: { commit: hash },
    }];
  });
}

export const gitAdapter: SourceAdapter = {
  type: 'git', parserVersion: 'git-log-1.0',
  detect: (locator) => statSync(locator).isDirectory(),
  preview: (locator) => ({ available: statSync(locator).isDirectory(), summary: 'Runs read-only git log for commit hashes, dates and subjects. No diff content.', wouldAccess: [`${locator}/.git` ] }),
  readSince(locator): ReadResult {
    const records = commits(locator);
    const times = records.map((record) => record.timestamp).sort();
    return { records, coverage: { ...emptyCoverage(), first: times[0] ?? null, last: times.at(-1) ?? null, records: records.length }, nextCursor: null };
  },
  resolveEvidence(locator, nativeId) { return commits(locator).find((record) => record.nativeId === nativeId) ?? null; },
  health(locator) {
    try { statSync(locator); return { available: true, error: null }; }
    catch { return { available: false, error: 'Git repository is missing or unreadable' }; }
  },
};
