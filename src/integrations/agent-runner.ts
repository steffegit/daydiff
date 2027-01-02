import { execFile } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentCliId, AgentCliStatus } from '../contracts.js';
import { dataDirectory } from '../app/data-dir.js';

/**
 * Runs the person's own coding agent (Claude Code or Codex) for small, bounded jobs, on their own
 * subscription and with a fast model. Daydiff never holds a model key. Every run:
 *   - has no built-in tools (no shell, no file edits);
 *   - may call only the MCP tools named for the job, everything else is denied;
 *   - saves no session, and its prompt starts with a marker the importer skips, so a run never
 *     shows up as work.
 */

export const AGENT_TASK_MARKER = '(Daydiff background task)';

export interface ExecResult { stdout: string; stderr: string }
export type Exec = (command: string, args: string[], options: { cwd?: string; timeoutMs: number; env?: NodeJS.ProcessEnv }) => Promise<ExecResult>;

export const runExec: Exec = (command, args, options) => new Promise((resolve, reject) => {
  execFile(command, args, {
    cwd: options.cwd, timeout: options.timeoutMs, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...options.env, NO_COLOR: '1' },
  }, (error, stdout, stderr) => {
    if (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      const timedOut = (error as { killed?: boolean }).killed === true;
      const detail = String(stderr).trim().split('\n').filter(Boolean).at(-1);
      reject(new Error(missing ? `${command} is not installed` : timedOut ? `${command} took too long and was stopped` : detail || error.message));
    } else resolve({ stdout: String(stdout), stderr: String(stderr) });
  });
});

const CLIS: Record<AgentCliId, { command: string; label: string }> = {
  'claude-code': { command: 'claude', label: 'Claude Code' },
  codex: { command: 'codex', label: 'Codex' },
};

/** What a job may do with the person's Jira MCP server. */
export type JiraAccess = 'none' | 'read' | 'worklog';

export interface AgentJob {
  prompt: string;
  /** Daydiff MCP tools the job may call, e.g. daydiff_jira_ready_worklogs. */
  daydiffTools?: string[];
  profileId?: string;
  jiraServer?: string | null;
  jira?: JiraAccess;
  timeoutMs?: number;
}

/** MCP server names that look like Jira. */
export function findJiraServer(names: string[]): string | null {
  return names.find((name) => /jira|atlassian/i.test(name)) ?? null;
}

/** Server names Codex accepts as bare TOML keys; anything else is not passed on. */
const SAFE_NAME = /^[A-Za-z0-9_-]+$/;

/** Known Jira MCP tools that add a worklog: Atlassian's server and the community mcp-atlassian. */
const WORKLOG_TOOLS = ['addWorklogToJiraIssue', 'jira_add_worklog'];

/** Read-only tool name patterns for Claude Code; the server segment is always literal. */
function jiraReadPatterns(server: string): string[] {
  return ['get*', 'search*', 'lookup*', 'jira_get*', 'jira_search*', 'atlassianUserInfo'].map((tool) => `mcp__${server}__${tool}`);
}

function toml(value: string): string { return JSON.stringify(value); }

export interface McpLaunch { command: string; args: string[]; env: Record<string, string> }

/** How the agent starts Daydiff's own MCP server against the same database. */
export function daydiffMcpLaunch(dbPath: string, profileId?: string): McpLaunch {
  const here = fileURLToPath(import.meta.url);
  const entry = join(dirname(here), '..', 'cli', here.endsWith('.ts') ? 'main.ts' : 'main.js');
  const tail = ['mcp', '--db', dbPath, ...(profileId ? ['--profile', profileId] : [])];
  if (process.versions.electron) return { command: process.execPath, args: [entry, ...tail], env: { ELECTRON_RUN_AS_NODE: '1' } };
  return { command: process.execPath, args: [...process.execArgv, entry, ...tail], env: {} };
}

/** The fastest, cheapest Codex model the person's Codex lists, if its cache says which. */
export function cheapCodexModel(codexHome = process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')): string | null {
  try {
    const cache = JSON.parse(readFileSync(join(codexHome, 'models_cache.json'), 'utf8')) as { models?: Array<Record<string, unknown>> };
    const listed = (cache.models ?? []).filter((model) => model.visibility === 'list' && typeof model.slug === 'string');
    const cheap = listed.filter((model) => /affordable|mini|easier tasks|lightweight/i.test(String(model.description ?? '')));
    const pick = cheap.sort((a, b) => Number(a.priority ?? 99) - Number(b.priority ?? 99))[0];
    return pick ? String(pick.slug) : null;
  } catch {
    return null;
  }
}

/** Pulls the first JSON object out of an answer that may be wrapped in prose or a code fence. */
export function extractJson<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  for (const candidate of [fenced, text].filter((item): item is string => Boolean(item))) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    try { return JSON.parse(candidate.slice(start, end + 1)) as T; } catch { /* try the next candidate */ }
  }
  return null;
}

export class AgentRunner {
  private static serverCache = new Map<AgentCliId, { at: number; names: string[] }>();

  constructor(
    private readonly dbPath: string | null,
    private readonly exec: Exec = runExec,
    private readonly codexModel: () => string | null = cheapCodexModel,
  ) {}

  /** Which CLIs are installed, and the Jira MCP server each one has. */
  async status(options: { checkServers?: boolean } = {}): Promise<AgentCliStatus[]> {
    const result: AgentCliStatus[] = [];
    for (const id of ['claude-code', 'codex'] as const) {
      const { command, label } = CLIS[id];
      let version: string | null = null;
      try { version = (await this.exec(command, ['--version'], { timeoutMs: 10_000 })).stdout.trim().split('\n')[0] || null; } catch { version = null; }
      const servers = version && options.checkServers ? await this.mcpServers(id) : [];
      result.push({ id, label, installed: Boolean(version), version, jiraServer: findJiraServer(servers) });
    }
    return result;
  }

  /** The MCP servers the person configured in that CLI; kept for ten minutes because listing is slow. */
  async mcpServers(id: AgentCliId): Promise<string[]> {
    const cached = AgentRunner.serverCache.get(id);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.names;
    let names: string[] = [];
    try {
      if (id === 'codex') {
        const listed = JSON.parse((await this.exec('codex', ['mcp', 'list', '--json'], { timeoutMs: 20_000 })).stdout) as Array<{ name?: unknown }>;
        names = listed.map((server) => server.name).filter((name): name is string => typeof name === 'string');
      } else {
        const { stdout } = await this.exec('claude', ['mcp', 'list'], { timeoutMs: 45_000 });
        names = stdout.split('\n').map((line) => /^([A-Za-z0-9_.@-]+):\s/.exec(line.trim())?.[1]).filter((name): name is string => Boolean(name));
      }
    } catch { names = []; }
    AgentRunner.serverCache.set(id, { at: Date.now(), names });
    return names;
  }

  private workDir(): string {
    return dataDirectory(this.dbPath, 'agent-runs');
  }

  /** Runs one job and returns the agent's final answer. */
  async run(id: AgentCliId, job: AgentJob): Promise<string> {
    const prompt = `${AGENT_TASK_MARKER}\n\n${job.prompt}`;
    const timeoutMs = job.timeoutMs ?? 180_000;
    const cwd = this.workDir();
    const daydiffTools = job.daydiffTools ?? [];
    const jira = job.jiraServer && job.jira && job.jira !== 'none' ? { server: job.jiraServer, access: job.jira } : null;
    if (daydiffTools.length > 0 && !this.dbPath) throw new Error('Daydiff needs a saved database to hand work to an agent');
    const launch = daydiffTools.length > 0 ? daydiffMcpLaunch(this.dbPath!, job.profileId) : null;

    if (id === 'claude-code') {
      const allowed = [
        ...daydiffTools.map((tool) => `mcp__daydiff__${tool}`),
        ...(jira ? jiraReadPatterns(jira.server) : []),
        ...(jira?.access === 'worklog' ? [...WORKLOG_TOOLS.map((tool) => `mcp__${jira.server}__${tool}`), `mcp__${jira.server}__getAccessibleAtlassianResources`] : []),
      ];
      const args = ['-p', prompt, '--model', 'haiku', '--output-format', 'json', '--no-session-persistence', '--tools', '', '--max-turns', '40'];
      if (launch) args.push('--mcp-config', JSON.stringify({ mcpServers: { daydiff: { type: 'stdio', ...launch } } }));
      // Without Jira the person's other MCP servers are not needed, so none are started.
      if (!jira) args.push('--strict-mcp-config');
      if (allowed.length > 0) args.push('--allowedTools', ...allowed);
      const { stdout } = await this.exec('claude', args, { cwd, timeoutMs });
      const parsed = extractJson<{ result?: unknown; is_error?: unknown; subtype?: unknown }>(stdout);
      if (!parsed) throw new Error('Claude Code gave no answer');
      if (parsed.is_error === true) throw new Error(typeof parsed.result === 'string' && parsed.result ? parsed.result : `Claude Code stopped (${String(parsed.subtype ?? 'error')})`);
      return typeof parsed.result === 'string' ? parsed.result : '';
    }

    const out = join(cwd, `answer-${process.pid}-${Date.now()}.txt`);
    const config: string[] = ['approval_policy="never"', 'model_reasoning_effort="low"'];
    if (launch) {
      config.push(`mcp_servers.daydiff.command=${toml(launch.command)}`);
      config.push(`mcp_servers.daydiff.args=[${launch.args.map(toml).join(', ')}]`);
      if (Object.keys(launch.env).length > 0) config.push(`mcp_servers.daydiff.env={ ${Object.entries(launch.env).map(([key, value]) => `${key} = ${toml(value)}`).join(', ')} }`);
      config.push('mcp_servers.daydiff.default_tools_approval_mode="prompt"');
      for (const tool of daydiffTools) config.push(`mcp_servers.daydiff.tools.${tool}.approval_mode="approve"`);
    }
    if (jira && SAFE_NAME.test(jira.server)) {
      // "writes" lets tools marked read-only run; anything else needs approval, which exec denies.
      config.push(`mcp_servers.${jira.server}.default_tools_approval_mode="writes"`);
      if (jira.access === 'worklog') for (const tool of WORKLOG_TOOLS) config.push(`mcp_servers.${jira.server}.tools.${tool}.approval_mode="approve"`);
    }
    const model = this.codexModel();
    const args = ['exec', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', '-o', out,
      ...(model ? ['-m', model] : []), ...config.flatMap((item) => ['-c', item]), prompt];
    try {
      await this.exec('codex', args, { cwd, timeoutMs });
      return existsSync(out) ? readFileSync(out, 'utf8') : '';
    } finally {
      rmSync(out, { force: true });
    }
  }
}
