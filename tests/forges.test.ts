import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { Forges, type CommandRunner } from '../src/integrations/forges.js';
import { cleanupTemp, makeService, tempDir } from './helpers.js';

afterEach(() => { cleanupTemp(); });

const NOW = '2027-01-11T07:55:00.000Z';

function github(reviews: Array<{ id: string; state: string; at: string }> = []) {
  return JSON.stringify({ data: { viewer: { login: 'ana', contributionsCollection: {
    pullRequestContributions: { nodes: [
      { occurredAt: '2027-01-08T08:10:00Z', pullRequest: { id: 'PR_1', number: 12, title: 'Portal validation rules', url: 'https://github.com/acme/portal/pull/12', headRefName: 'app-42-validation', repository: { nameWithOwner: 'acme/portal' } } },
    ] },
    pullRequestReviewContributions: { nodes: reviews.map((review) => ({
      occurredAt: review.at, pullRequestReview: { id: review.id, state: review.state },
      pullRequest: { number: 7, title: 'OPS-17 fix invoice export', url: 'https://github.com/acme/ops/pull/7', headRefName: 'fix', repository: { nameWithOwner: 'acme/ops' } },
    })) },
  } } } });
}

function fakeRunner(responses: { github?: () => string; gitlab?: boolean }): { run: CommandRunner; calls: string[][] } {
  const calls: string[][] = [];
  const run: CommandRunner = async (command, args) => {
    calls.push([command, ...args]);
    if (command === 'gh') {
      if (!responses.github) throw new Error('gh is not installed');
      if (args[0] === 'api' && args[1] === 'user') return 'ana\n';
      return responses.github();
    }
    if (!responses.gitlab) throw new Error('glab is not installed');
    if (args[1] === 'user') return JSON.stringify({ username: 'ana.pop' });
    if (args[1] === '--paginate') return JSON.stringify([
      { id: 1, action_name: 'opened', created_at: '2027-01-08T09:00:00Z', target_type: 'MergeRequest', target_iid: 3, target_title: 'APP-50 export', project_id: 9 },
      { id: 2, action_name: 'approved', created_at: '2027-01-08T10:00:00Z', target_type: 'MergeRequest', target_iid: 4, target_title: 'Docs', project_id: 9 },
      { id: 3, action_name: 'pushed to', created_at: '2027-01-08T11:00:00Z', target_type: null, target_iid: null, target_title: null, project_id: 9 },
    ]);
    return JSON.stringify({ path_with_namespace: 'acme/billing', web_url: 'https://gitlab.com/acme/billing' });
  };
  return { run, calls };
}

function service() {
  const dbPath = join(tempDir(), 'daydiff.sqlite');
  const created = makeService(NOW, dbPath);
  created.initProfile({ id: 'work', timezone: 'Europe/Bucharest', locale: 'en' });
  return created;
}

describe('pull requests and reviews from gh and glab', () => {
  it('reports which CLIs are installed and signed in', async () => {
    const svc = service();
    try {
      const { run } = fakeRunner({ github: () => github() });
      const status = await new Forges(svc, run).status('work');
      expect(status.map((item) => [item.forge, item.available, item.login, item.connected])).toEqual([
        ['github', true, 'ana', false],
        ['gitlab', false, null, false],
      ]);
      expect(status[1]?.problem).toMatch(/glab is not installed/);
    } finally { svc.close(); }
  });

  it('imports opened pull requests and reviews as evidence linked by issue key, without time', async () => {
    const svc = service();
    try {
      let reviews = [{ id: 'R_1', state: 'APPROVED', at: '2027-01-08T12:00:00Z' }];
      const { run, calls } = fakeRunner({ github: () => github(reviews) });
      const forges = new Forges(svc, run);
      expect(await forges.connect('work', 'github')).toEqual({ imported: 2 });
      const query = calls.find((call) => call[2] === 'graphql')!;
      expect(query).toContain('from=2026-09-13T07:55:00.000Z');
      const evidence = svc.repo.listEvidence('work');
      expect(evidence.map((item) => [item.title, item.issue, item.evidenceType]).sort()).toEqual([
        ['Approved PR acme/ops#7: OPS-17 fix invoice export', 'OPS-17', 'review'],
        ['Opened PR acme/portal#12: Portal validation rules', 'APP-42', 'pull-request'],
      ]);
      const activities = svc.repo.listActivities('work');
      expect(activities.flatMap((activity) => activity.timeEntries)).toEqual([]);

      reviews = [...reviews, { id: 'R_2', state: 'CHANGES_REQUESTED', at: '2027-01-09T08:00:00Z' }];
      expect(await forges.refresh('work')).toEqual({ imported: 1, failed: 0 });
      expect((await forges.status('work'))[0]).toMatchObject({ connected: true, records: 3 });

      forges.disconnect('work', 'github');
      expect(await forges.refresh('work')).toEqual({ imported: 0, failed: 0 });
      expect((await forges.status('work'))[0]?.connected).toBe(false);
      await forges.connect('work', 'github');
      expect((await forges.status('work'))[0]?.connected).toBe(true);
    } finally { svc.close(); }
  });

  it('links a pull request to existing work with the same issue key', async () => {
    const svc = service();
    try {
      const existing = svc.addManualActivity('work', { title: 'Portal validation', issue: 'APP-42', workDate: '2027-01-08', confirmedSeconds: 3600 });
      const { run } = fakeRunner({ github: () => github() });
      await new Forges(svc, run).connect('work', 'github');
      const linked = svc.repo.requireActivity(existing.id);
      expect(linked.evidence.some((item) => item.title.startsWith('Opened PR acme/portal#12'))).toBe(true);
    } finally { svc.close(); }
  });

  it('reads GitLab merge request events and their project names', async () => {
    const svc = service();
    try {
      const { run } = fakeRunner({ gitlab: true });
      expect(await new Forges(svc, run).connect('work', 'gitlab')).toEqual({ imported: 2 });
      const titles = svc.repo.listEvidence('work').map((item) => item.title).sort();
      expect(titles).toEqual(['Approved MR acme/billing!4: Docs', 'Opened MR acme/billing!3: APP-50 export']);
    } finally { svc.close(); }
  });

  it('records a failure on the source and keeps what was read before', async () => {
    const svc = service();
    try {
      let fail = false;
      const { run } = fakeRunner({ github: () => { if (fail) throw new Error('HTTP 401: Bad credentials'); return github(); } });
      const forges = new Forges(svc, run);
      await forges.connect('work', 'github');
      fail = true;
      expect(await forges.refresh('work')).toEqual({ imported: 0, failed: 1 });
      expect((await forges.status('work'))[0]?.lastError).toMatch(/Bad credentials/);
      expect(svc.repo.listEvidence('work')).toHaveLength(1);
    } finally { svc.close(); }
  });
});
