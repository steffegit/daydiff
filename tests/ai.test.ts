import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AiAssistant, parseSuggestions, routeActivity } from '../src/app/ai.js';
import type { Activity, SourceType } from '../src/contracts.js';
import { seedDemo, DEMO_NOW } from '../src/demo/seed.js';
import { AGENT_TASK_MARKER, AgentRunner, cheapCodexModel, extractJson, findJiraServer, type Exec } from '../src/integrations/agent-runner.js';
import { cleanupTemp, fixturesRoot, makeService, tempDir } from './helpers.js';

afterEach(() => { cleanupTemp(); });

interface Call { command: string; args: string[]; cwd?: string }

/** A stand-in for the claude and codex CLIs that records each call. */
function fakeExec(answer: string, options: { servers?: string[]; missing?: string[] } = {}): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = async (command, args, run) => {
    calls.push({ command, args, cwd: run.cwd });
    if (options.missing?.includes(command)) throw new Error(`${command} is not installed`);
    if (args[0] === '--version') return { stdout: `${command} 1.0.0\n`, stderr: '' };
    if (args[0] === 'mcp') {
      const servers = options.servers ?? [];
      return command === 'codex'
        ? { stdout: JSON.stringify(servers.map((name) => ({ name }))), stderr: '' }
        : { stdout: `Checking MCP server health…\n\n${servers.map((name) => `${name}: https://example.test/mcp (HTTP) - ✓ Connected`).join('\n')}\n`, stderr: '' };
    }
    if (command === 'claude') return { stdout: JSON.stringify({ type: 'result', is_error: false, result: answer }), stderr: '' };
    const out = args[args.indexOf('-o') + 1]!;
    writeFileSync(out, answer);
    return { stdout: '', stderr: '' };
  };
  return { exec, calls };
}

describe('agent runner', () => {
  it('runs Claude Code with no built-in tools, no saved session, a fast model and only the named MCP tools', async () => {
    const { exec, calls } = fakeExec('{"ok":true}');
    const runner = new AgentRunner(join(tempDir(), 'daydiff.sqlite'), exec);
    const answer = await runner.run('claude-code', {
      prompt: 'Do the thing', profileId: 'work', daydiffTools: ['daydiff_jira_ready_worklogs'], jiraServer: 'atlassian', jira: 'worklog',
    });
    expect(answer).toBe('{"ok":true}');
    const { args } = calls[0]!;
    expect(args[0]).toBe('-p');
    expect(args[1]!.startsWith(AGENT_TASK_MARKER)).toBe(true);
    expect(args).toEqual(expect.arrayContaining(['--model', 'haiku', '--no-session-persistence', '--tools', '']));
    const allowed = args.slice(args.indexOf('--allowedTools') + 1);
    expect(allowed).toContain('mcp__daydiff__daydiff_jira_ready_worklogs');
    expect(allowed).toContain('mcp__atlassian__addWorklogToJiraIssue');
    // Nothing that could change or delete other Jira data.
    expect(allowed.some((tool) => /delete|edit|update|create|transition/i.test(tool))).toBe(false);
    expect(allowed.every((tool) => /^mcp__[A-Za-z0-9_-]+__/.test(tool))).toBe(true);
    const config = JSON.parse(args[args.indexOf('--mcp-config') + 1]!) as { mcpServers: { daydiff: { args: string[] } } };
    expect(config.mcpServers.daydiff.args).toEqual(expect.arrayContaining(['mcp', '--profile', 'work']));
    expect(args).not.toContain('--strict-mcp-config');
  });

  it('starts none of the person\'s MCP servers when a job does not need Jira', async () => {
    const { exec, calls } = fakeExec('{}');
    await new AgentRunner(null, exec).run('claude-code', { prompt: 'x' });
    expect(calls[0]!.args).toContain('--strict-mcp-config');
    expect(calls[0]!.args).not.toContain('--allowedTools');
  });

  it('runs Codex read-only and ephemeral, lets Jira run only read-only tools, and pre-approves just the worklog tools', async () => {
    const { exec, calls } = fakeExec('{"done":1}');
    const runner = new AgentRunner(join(tempDir(), 'daydiff.sqlite'), exec, () => 'fast-model');
    expect(await runner.run('codex', { prompt: 'x', daydiffTools: ['daydiff_jira_mark_logged'], jiraServer: 'jira', jira: 'worklog' })).toBe('{"done":1}');
    const { args } = calls[0]!;
    expect(args.slice(0, 5)).toEqual(['exec', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only']);
    expect(args).toEqual(expect.arrayContaining(['-m', 'fast-model', 'approval_policy="never"', 'mcp_servers.jira.default_tools_approval_mode="writes"',
      'mcp_servers.jira.tools.jira_add_worklog.approval_mode="approve"', 'mcp_servers.daydiff.tools.daydiff_jira_mark_logged.approval_mode="approve"',
      'mcp_servers.daydiff.default_tools_approval_mode="prompt"']));
    expect(args.at(-1)!.startsWith(AGENT_TASK_MARKER)).toBe(true);
  });

  it('does not pass a Codex server name that is not a plain key', async () => {
    const { exec, calls } = fakeExec('');
    await new AgentRunner(null, exec, () => null).run('codex', { prompt: 'x', jiraServer: 'my jira"]', jira: 'read' });
    expect(calls[0]!.args.join(' ')).not.toContain('my jira');
    expect(calls[0]!.args).not.toContain('-m');
  });

  it('reports installed CLIs and finds a Jira server by name', async () => {
    const { exec } = fakeExec('', { servers: ['github', 'atlassian'], missing: ['codex'] });
    const status = await new AgentRunner(null, exec).status({ checkServers: true });
    expect(status).toEqual([
      { id: 'claude-code', label: 'Claude Code', installed: true, version: 'claude 1.0.0', jiraServer: 'atlassian' },
      { id: 'codex', label: 'Codex', installed: false, version: null, jiraServer: null },
    ]);
    expect(findJiraServer(['linear', 'my-jira'])).toBe('my-jira');
  });

  it('picks the cheap model from the Codex model list and reads JSON out of prose', () => {
    const home = mkdtempSync(join(tmpdir(), 'daydiff-codex-'));
    writeFileSync(join(home, 'models_cache.json'), JSON.stringify({ models: [
      { slug: 'big', description: 'Our most capable model.', visibility: 'list', priority: 1 },
      { slug: 'hidden-cheap', description: 'Fast and affordable.', visibility: 'hide', priority: 2 },
      { slug: 'small', description: 'Fast and affordable model for easier tasks.', visibility: 'list', priority: 3 },
    ] }));
    expect(cheapCodexModel(home)).toBe('small');
    expect(cheapCodexModel(join(home, 'missing'))).toBeNull();
    expect(extractJson<{ a: number }>('Sure!\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJson('no json here')).toBeNull();
  });
});

function activity(id: string, evidence: Array<{ sourceId: string; title: string; said?: string }>): Activity {
  return {
    id, title: `Work ${id}`, project: null, client: null, issue: null,
    evidence: evidence.map((item, index) => ({
      id: `${id}-e${index}`, sourceId: item.sourceId, title: item.title,
      metadata: { parts: item.said ? [{ id: 'p', timestamp: DEMO_NOW, actor: 'human', text: item.said }] : [] },
    })),
  } as unknown as Activity;
}

describe('what is sent to which agent', () => {
  const types = new Map<string, SourceType>([['c', 'claude-code'], ['x', 'codex'], ['o', 'opencode'], ['cal', 'calendar-ics'], ['git', 'git']]);

  it('sends an agent session only to the agent it came from', () => {
    expect(routeActivity(activity('a', [{ sourceId: 'x', title: 't', said: 'fix the export' }]), types, 'claude-code')).toMatchObject({ agent: 'codex', item: { said: ['fix the export'] } });
    expect(routeActivity(activity('b', [{ sourceId: 'c', title: 't', said: 'hello' }, { sourceId: 'git', title: 'Fix login' }]), types, 'codex'))
      .toMatchObject({ agent: 'claude-code', item: { said: ['hello'], related: ['Fix login'] } });
  });

  it('sends only titles of non-agent work to the chosen agent, and never mixes or forwards other agents', () => {
    expect(routeActivity(activity('c', [{ sourceId: 'cal', title: 'Standup' }]), types, 'codex')).toMatchObject({ agent: 'codex', item: { said: [], related: ['Standup'] } });
    expect(routeActivity(activity('d', [{ sourceId: 'o', title: 't', said: 'secret' }]), types, 'claude-code')).toBeNull();
    expect(routeActivity(activity('e', [{ sourceId: 'c', title: 't', said: 'a' }, { sourceId: 'x', title: 't', said: 'b' }]), types, 'claude-code')).toBeNull();
  });

  it('keeps only answers for the work it was asked about, with valid keys', () => {
    const parsed = parseSuggestions(JSON.stringify({ suggestions: [
      { id: 'a', issue: 'app-42', title: 'Validate the portal form', reason: 'Mentioned in the session.' },
      { id: 'b', issue: 'not a key', title: null, reason: 'x' },
      { id: 'zzz', issue: 'APP-1', title: 'Other', reason: 'x' },
    ] }), new Set(['a', 'b']));
    expect(parsed).toEqual([{ activityId: 'a', issue: 'APP-42', title: 'Validate the portal form', reason: 'Mentioned in the session.' }]);
  });
});

describe('AI suggestions in the day', () => {
  function demo() {
    const service = makeService(DEMO_NOW, join(tempDir(), 'daydiff.sqlite'));
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    return service;
  }

  it('stays off until turned on, then shows the agent\'s proposals as needs that change nothing by themselves', async () => {
    const service = demo();
    try {
      const before = service.state('work', { date: '2027-01-08' });
      const need = before.needs.find((item) => item.kind === 'issue')!;
      const runner = new AgentRunner(service.dbPath, fakeExec(JSON.stringify({ suggestions: [
        { id: need.activityId, issue: 'OPS-17', title: 'Fix the invoice export', reason: 'The session talks about the invoice export.' },
      ] })).exec);
      const ai = new AiAssistant(service, runner);
      await expect(ai.suggestDay('work', before.selection.id)).rejects.toThrow(/off/);

      service.repo.updateGlobalSettings({ preferences: { suggestionsEnabled: true } });
      const result = await ai.suggestDay('work', before.selection.id);
      expect(result.suggested).toBe(1);
      const after = service.state('work', { date: '2027-01-08' });
      expect(after.needs.find((item) => item.kind === 'issue')).toMatchObject({ issue: 'OPS-17', basis: 'ai', reason: 'The session talks about the invoice export.' });
      expect(after.needs.find((item) => item.kind === 'title')).toMatchObject({ activityId: need.activityId, suggestedTitle: 'Fix the invoice export', basis: 'ai' });
      expect(service.repo.requireActivity(need.activityId!).issue).toBeNull();

      service.repo.updateGlobalSettings({ preferences: { suggestionsEnabled: false } });
      expect(service.state('work', { date: '2027-01-08' }).needs.some((item) => item.basis === 'ai')).toBe(false);
    } finally { service.close(); }
  });

  it('stores issue titles the agent finds and shows them on the work', async () => {
    const service = demo();
    try {
      service.repo.updateGlobalSettings({ preferences: { suggestionsEnabled: true } });
      const target = service.state('work', { date: '2027-01-08' }).needs.find((item) => item.kind === 'issue')!.activityId!;
      service.updateActivity('work', target, { issue: 'OPS-99' });
      const { exec, calls } = fakeExec(JSON.stringify({ issues: { 'OPS-99': { title: 'Invoice export', project: 'Ops', status: 'In Progress' }, 'NOPE-1': { title: 'x' } } }), { servers: ['atlassian'] });
      const found = await new AiAssistant(service, new AgentRunner(service.dbPath, exec)).lookupIssueTitles('work', ['OPS-99', 'APP-42']);
      expect(found).toEqual({ found: 1 });
      // APP-42 already has a title in the catalog, so only OPS-99 is asked for.
      expect(calls.find((call) => call.args[0] === '-p')?.args[1]).toMatch(/Keys: OPS-99$/);
      const state = service.state('work', { date: '2027-01-08' });
      expect(state.activities.find((item) => item.id === target)?.issueTitle).toBe('Invoice export');
      expect(state.activities.find((item) => item.issue === 'APP-42')?.issueTitle).toBe('Customer portal validation rules');
    } finally { service.close(); }
  });
});

describe('importing agent sessions', () => {
  it('skips sessions Daydiff itself gave to an agent', () => {
    const root = tempDir();
    const service = makeService(DEMO_NOW, join(root, 'daydiff.sqlite'));
    try {
      service.initProfile({ id: 'work', timezone: 'UTC', locale: 'en', authorizedRoots: [root] });
      const line = (sessionId: string, text: string, at: string) => JSON.stringify({ type: 'user', sessionId, timestamp: at, message: { role: 'user', content: text } });
      writeFileSync(join(root, 'run.jsonl'), `${line('run', `${AGENT_TASK_MARKER}\n\nSuggest titles`, '2027-01-08T09:00:00Z')}\n`);
      writeFileSync(join(root, 'real.jsonl'), `${line('real', 'Fix APP-42', '2027-01-08T09:00:00Z')}\n${line('real', 'More', '2027-01-08T09:05:00Z')}\n`);
      service.import('work', 'claude-code', root, { consent: true });
      expect(service.repo.listEvidence('work').map((evidence) => evidence.nativeId)).toEqual(['real']);
    } finally { service.close(); }
  });
});
