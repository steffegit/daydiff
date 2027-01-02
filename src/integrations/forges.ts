import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ForgeConnection } from '../contracts.js';
import type { DaydiffService } from '../app/service.js';
import { dataDirectory } from '../app/data-dir.js';
import type { ForgeEvent, ForgeFile, ForgeId } from '../sources/forge.js';

/**
 * Reads the user's own pull requests and reviews with the GitHub (`gh`) or GitLab (`glab`) CLI they
 * are already signed in to. Daydiff never sees a token: the CLI does the request.
 */

export type CommandRunner = (command: string, args: string[]) => Promise<string>;

const DAYS_BACK = 120;

export const runCommand: CommandRunner = (command, args) => new Promise((resolve, reject) => {
  execFile(command, args, { timeout: 30_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GLAB_NO_PROMPT: '1' } }, (error, stdout, stderr) => {
    if (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      reject(new Error(missing ? `${command} is not installed` : (String(stderr).trim().split('\n')[0] || error.message)));
    } else resolve(String(stdout));
  });
});

const CLI: Record<ForgeId, { command: string; label: string }> = {
  github: { command: 'gh', label: 'GitHub' },
  gitlab: { command: 'glab', label: 'GitLab' },
};

const GITHUB_QUERY = `query($from: DateTime!, $to: DateTime!) {
  viewer {
    login
    contributionsCollection(from: $from, to: $to) {
      pullRequestContributions(first: 100) { nodes { occurredAt pullRequest { id number title url headRefName repository { nameWithOwner } } } }
      pullRequestReviewContributions(first: 100) { nodes { occurredAt pullRequestReview { id state } pullRequest { number title url headRefName repository { nameWithOwner } } } }
    }
  }
}`;

interface GithubPr { id?: string; number: number; title: string; url: string; headRefName?: string | null; repository: { nameWithOwner: string } }
interface GithubResponse {
  data?: { viewer?: { login: string; contributionsCollection: {
    pullRequestContributions: { nodes: Array<{ occurredAt: string; pullRequest: GithubPr }> };
    pullRequestReviewContributions: { nodes: Array<{ occurredAt: string; pullRequestReview: { id: string; state: string }; pullRequest: GithubPr }> };
  } } };
  errors?: Array<{ message: string }>;
}

async function githubEvents(run: CommandRunner, now: Date): Promise<{ login: string; events: ForgeEvent[] }> {
  const from = new Date(now.getTime() - DAYS_BACK * 86_400_000).toISOString();
  const output = await run('gh', ['api', 'graphql', '-f', `query=${GITHUB_QUERY}`, '-f', `from=${from}`, '-f', `to=${now.toISOString()}`]);
  const parsed = JSON.parse(output) as GithubResponse;
  if (parsed.errors?.length) throw new Error(parsed.errors[0]!.message);
  const viewer = parsed.data?.viewer;
  if (!viewer) throw new Error('GitHub did not return your account');
  const events: ForgeEvent[] = [];
  for (const node of viewer.contributionsCollection.pullRequestContributions.nodes) {
    const pr = node.pullRequest;
    events.push({ id: `pr-${pr.id ?? `${pr.repository.nameWithOwner}#${pr.number}`}`, kind: 'opened', at: node.occurredAt, title: pr.title, number: pr.number, repo: pr.repository.nameWithOwner, url: pr.url, branch: pr.headRefName ?? null });
  }
  for (const node of viewer.contributionsCollection.pullRequestReviewContributions.nodes) {
    const pr = node.pullRequest;
    const state = node.pullRequestReview.state;
    events.push({
      id: `review-${node.pullRequestReview.id}`, kind: state === 'APPROVED' ? 'approved' : state === 'CHANGES_REQUESTED' ? 'changes-requested' : state === 'COMMENTED' ? 'commented' : 'reviewed',
      at: node.occurredAt, title: pr.title, number: pr.number, repo: pr.repository.nameWithOwner, url: pr.url, branch: pr.headRefName ?? null,
    });
  }
  return { login: viewer.login, events };
}

interface GitlabEvent { id: number; action_name: string; created_at: string; target_type: string | null; target_iid: number | null; target_title: string | null; project_id: number }

const GITLAB_KIND: Record<string, ForgeEvent['kind']> = { opened: 'opened', accepted: 'merged', approved: 'approved', 'commented on': 'commented' };

async function gitlabEvents(run: CommandRunner, now: Date): Promise<{ login: string; events: ForgeEvent[] }> {
  const user = JSON.parse(await run('glab', ['api', 'user'])) as { username: string };
  const after = new Date(now.getTime() - DAYS_BACK * 86_400_000).toISOString().slice(0, 10);
  const raw = JSON.parse(await run('glab', ['api', '--paginate', `events?after=${after}&target_type=merge_request&per_page=100`])) as GitlabEvent[];
  const projects = new Map<number, { path: string; url: string }>();
  for (const id of new Set(raw.map((event) => event.project_id))) {
    try {
      const project = JSON.parse(await run('glab', ['api', `projects/${id}`])) as { path_with_namespace: string; web_url: string };
      projects.set(id, { path: project.path_with_namespace, url: project.web_url });
    } catch { projects.set(id, { path: `project ${id}`, url: '' }); }
  }
  const events: ForgeEvent[] = [];
  for (const event of raw) {
    const kind = GITLAB_KIND[event.action_name];
    if (!kind || event.target_iid === null) continue;
    const project = projects.get(event.project_id)!;
    events.push({
      id: `event-${event.id}`, kind, at: event.created_at, title: event.target_title ?? '', number: event.target_iid, repo: project.path,
      url: project.url ? `${project.url}/-/merge_requests/${event.target_iid}` : '',
    });
  }
  return { login: user.username, events };
}

export class Forges {
  constructor(private readonly service: DaydiffService, private readonly run: CommandRunner = runCommand) {}

  private file(profileId: string, forge: ForgeId): string {
    return join(dataDirectory(this.service.dbPath, 'forges'), `forge-${forge}-${profileId.replace(/[^a-z0-9_-]/gi, '_')}.json`);
  }

  private source(profileId: string, forge: ForgeId) {
    const locator = this.file(profileId, forge);
    return this.service.repo.listSources(profileId).find((source) => source.type === 'forge' && source.locator === locator) ?? null;
  }

  /** Whether each CLI is installed and signed in. Nothing is read from the account beyond its name. */
  async status(profileId: string): Promise<ForgeConnection[]> {
    this.service.repo.requireProfile(profileId);
    const results: ForgeConnection[] = [];
    for (const forge of ['github', 'gitlab'] as const) {
      const source = this.source(profileId, forge);
      let available = false;
      let login: string | null = null;
      let problem: string | null = null;
      try {
        login = forge === 'github'
          ? (await this.run('gh', ['api', 'user', '--jq', '.login'])).trim()
          : (JSON.parse(await this.run('glab', ['api', 'user'])) as { username: string }).username;
        available = Boolean(login);
      } catch (error) { problem = error instanceof Error ? error.message : 'Not available'; }
      results.push({
        forge, label: CLI[forge].label, command: CLI[forge].command, available, login, problem,
        connected: Boolean(source?.enabled), sourceId: source?.id ?? null, records: source?.coverage.records ?? 0, lastError: source?.lastError ?? null,
      });
    }
    return results;
  }

  private async sync(profileId: string, forge: ForgeId): Promise<number> {
    const { login, events } = forge === 'github' ? await githubEvents(this.run, new Date(this.service.repo.clock())) : await gitlabEvents(this.run, new Date(this.service.repo.clock()));
    const locator = this.file(profileId, forge);
    const file: ForgeFile = { forge, login, fetchedAt: this.service.repo.clock(), events };
    writeFileSync(locator, JSON.stringify(file), { encoding: 'utf8', mode: 0o600 });
    const profile = this.service.repo.requireProfile(profileId);
    const directory = dataDirectory(this.service.dbPath, 'forges');
    if (!profile.authorizedRoots.includes(directory)) this.service.repo.updateProfile(profileId, { authorizedRoots: [...profile.authorizedRoots, directory] });
    const existing = this.source(profileId, forge);
    if (existing && !existing.enabled) this.service.repo.updateSource(existing.id, { enabled: true });
    return this.service.import(profileId, 'forge', locator, { consent: true }).imported;
  }

  /** Starts reading pull requests and reviews from one forge. */
  async connect(profileId: string, forge: ForgeId): Promise<{ imported: number }> {
    if (forge !== 'github' && forge !== 'gitlab') throw new Error(`Unknown forge: ${String(forge)}`);
    return { imported: await this.sync(profileId, forge) };
  }

  disconnect(profileId: string, forge: ForgeId): void {
    const source = this.source(profileId, forge);
    if (source) this.service.repo.updateSource(source.id, { enabled: false });
  }

  /** Reads connected forges again; a failing one is recorded on its source and does not stop the other. */
  async refresh(profileId: string): Promise<{ imported: number; failed: number }> {
    let imported = 0;
    let failed = 0;
    for (const forge of ['github', 'gitlab'] as const) {
      if (!this.source(profileId, forge)?.enabled) continue;
      try { imported += await this.sync(profileId, forge); } catch (error) {
        failed += 1;
        const source = this.source(profileId, forge);
        if (source) this.service.repo.updateSource(source.id, { lastError: error instanceof Error ? error.message : 'Could not be read' });
      }
    }
    return { imported, failed };
  }
}
