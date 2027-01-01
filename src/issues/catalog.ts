import { readFileSync } from 'node:fs';
import { parseCsv } from '../util/csv.js';
import type { Repository } from '../index/repository.js';

export interface IssueRecord { key: string; project: string; summary: string; status: string }

export function parseIssueCatalog(text: string): { issues: IssueRecord[]; warnings: string[] } {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const header = rows.shift()?.values ?? [];
  if (header.join(',') !== 'key,project,summary,status') throw new Error('Issue catalog header must be key,project,summary,status');
  const issues: IssueRecord[] = [];
  const warnings: string[] = [];
  for (const row of rows) {
    const [key, project, summary, status] = row.values;
    if (!key || !project || !summary || !status) {
      warnings.push(`Line ${row.line}: issue row needs key, project, summary and status`);
      continue;
    }
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
      warnings.push(`Line ${row.line}: invalid issue key ${key}`);
      continue;
    }
    issues.push({ key, project, summary, status });
  }
  return { issues, warnings };
}

export function importIssueCatalog(repo: Repository, profileId: string, path: string): { imported: number; warnings: string[] } {
  const parsed = parseIssueCatalog(readFileSync(path, 'utf8'));
  repo.db.transaction(() => {
    const statement = repo.db.prepare('INSERT INTO issue_catalog(profile_id,key,project,summary,status) VALUES (?,?,?,?,?) ON CONFLICT(profile_id,key) DO UPDATE SET project=excluded.project,summary=excluded.summary,status=excluded.status');
    for (const issue of parsed.issues) statement.run(profileId, issue.key, issue.project, issue.summary, issue.status);
  })();
  return { imported: parsed.issues.length, warnings: parsed.warnings };
}

export function issueExists(repo: Repository, profileId: string, key: string): boolean {
  return Boolean(repo.db.prepare('SELECT 1 FROM issue_catalog WHERE profile_id=? AND key=?').get(profileId, key));
}
