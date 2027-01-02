import { readFileSync, statSync } from 'node:fs';
import { emptyCoverage } from '../index/repository.js';
import { redactExcerpt, redactText } from '../util/redact.js';
import type { ImportedRecord, ReadResult, SourceAdapter } from './types.js';

/**
 * Pull requests and reviews from GitHub or GitLab, saved by Daydiff from the user's own `gh` or
 * `glab` login. They mark when work happened and link to it by issue key; they never add time.
 */

export type ForgeId = 'github' | 'gitlab';
export type ForgeEventKind = 'opened' | 'merged' | 'reviewed' | 'approved' | 'changes-requested' | 'commented';

export interface ForgeEvent {
  id: string;
  kind: ForgeEventKind;
  at: string;
  title: string;
  number: number;
  repo: string;
  url: string;
  branch?: string | null;
}

export interface ForgeFile {
  forge: ForgeId;
  login: string;
  fetchedAt: string;
  events: ForgeEvent[];
}

const ISSUE_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/;

const VERB: Record<ForgeEventKind, string> = {
  opened: 'Opened', merged: 'Merged', reviewed: 'Reviewed', approved: 'Approved', 'changes-requested': 'Requested changes on', commented: 'Commented on',
};

function issueFrom(event: ForgeEvent): string | null {
  return ISSUE_KEY.exec(event.title)?.[1] ?? (event.branch ? ISSUE_KEY.exec(event.branch.toUpperCase())?.[1] ?? null : null);
}

export function forgeRecords(file: ForgeFile, locator: string): ReadResult {
  const records: ImportedRecord[] = [];
  const warnings: string[] = [];
  let quarantined = 0;
  const label = file.forge === 'github' ? 'PR' : 'MR';
  for (const event of file.events) {
    try {
      if (!event.id || !event.at || Number.isNaN(Date.parse(event.at))) throw new Error('event without id or time');
      const reference = `${event.repo}${file.forge === 'github' ? '#' : '!'}${event.number}`;
      const title = `${VERB[event.kind] ?? 'Worked on'} ${label} ${reference}: ${event.title}`;
      records.push({
        nativeId: `${file.forge}:${event.id}`, timestamp: new Date(event.at).toISOString(), actor: file.login,
        locator: `${locator}#${event.id}`, title, excerpt: redactExcerpt(title), evidenceType: event.kind === 'opened' || event.kind === 'merged' ? 'pull-request' : 'review',
        issue: issueFrom(event),
        parts: [{ id: `forge-${event.id}`, timestamp: new Date(event.at).toISOString(), actor: 'human', text: redactText(title) }],
        metadata: { forge: file.forge, kind: event.kind, repo: event.repo, number: event.number, url: event.url, ...(event.branch ? { branch: event.branch } : {}) },
      });
    } catch (error) {
      quarantined += 1;
      warnings.push(error instanceof Error ? error.message : 'Unreadable event');
    }
  }
  const times = records.map((record) => record.timestamp).sort();
  return {
    records, nextCursor: null,
    coverage: { ...emptyCoverage(), first: times[0] ?? null, last: times.at(-1) ?? null, records: records.length, warnings, quarantined },
  };
}

function read(locator: string): ReadResult {
  const parsed = JSON.parse(readFileSync(locator, 'utf8')) as ForgeFile;
  if ((parsed.forge !== 'github' && parsed.forge !== 'gitlab') || !Array.isArray(parsed.events)) throw new Error('Not a Daydiff pull request file');
  return forgeRecords(parsed, locator);
}

export const forgeAdapter: SourceAdapter = {
  type: 'forge', parserVersion: 'forge-1.0',
  detect: (locator) => /forge-(github|gitlab)[^/]*\.json$/i.test(locator),
  preview: (locator) => ({ available: statSync(locator).isFile(), summary: 'Reads pull requests and reviews saved from gh or glab.', wouldAccess: [locator] }),
  readSince: (locator) => read(locator),
  resolveEvidence(locator, nativeId) { return read(locator).records.find((record) => record.nativeId === nativeId) ?? null; },
  health(locator) { try { return { available: statSync(locator).isFile(), error: null }; } catch { return { available: false, error: 'Pull request file is missing' }; } },
};
