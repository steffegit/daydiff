import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { DaydiffService } from '../src/app/service.js';
import { DEMO_NOW, seedDemo } from '../src/demo/seed.js';
import { JiraService } from '../src/integrations/jira-service.js';
import { startMcpHttpServer } from '../src/mcp/http.js';
import { createDaydiffMcpServer } from '../src/mcp/server.js';
import { cleanupTemp, fixturesRoot, makeService, tempDir, WORK_DATE } from './helpers.js';

const CLI = resolve(process.cwd(), 'src/cli/main.ts');
const TSX_LOADER = import.meta.resolve('tsx');

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function isolatedEnv(home: string, extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  delete env.DAYDIFF_DB;
  delete env.DAYDIFF_DESKTOP_DB;
  delete env.DAYDIFF_DEMO_DB;
  delete env.DAYDIFF_MCP_TOKEN;
  env.HOME = home;
  env.USERPROFILE = home;
  Object.assign(env, extra);
  return env;
}

function runCli(args: string[], options: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--import', TSX_LOADER, CLI, ...args], {
    cwd: options.cwd ?? process.cwd(),
    env: options.env ?? process.env,
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

async function connectStdioCli(home: string, cwd: string, args: string[] = ['mcp']): Promise<{ client: Client; transport: StdioClientTransport }> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', TSX_LOADER, CLI, ...args],
    cwd,
    env: isolatedEnv(home),
    stderr: 'pipe',
  });
  const client = new Client({ name: 'stdio-auto-test-client', version: '1.0.0' });
  await client.connect(transport);
  cleanups.push(() => client.close());
  return { client, transport };
}

async function setupMcp() {
  const service = new DaydiffService({ clock: () => DEMO_NOW });
  cleanups.push(() => service.close());
  seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
  const jira = new JiraService({ repo: service.repo });
  const server = createDaydiffMcpServer({ service, profileId: 'work', jira });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'daydiff-test-client', version: '1.0.0' });
  await client.connect(clientTransport);
  cleanups.push(() => client.close());
  return { service, jira, client };
}

function structured(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
  return (result.structuredContent ?? {}) as Record<string, unknown>;
}

describe('Daydiff MCP server tools', () => {
  it('exposes safe read/report/Jira tools and no approval, import, or destructive admin tools', async () => {
    const { client } = await setupMcp();
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining([
      'daydiff_list_profiles', 'daydiff_sources', 'daydiff_list_work', 'daydiff_generate_report',
      'daydiff_prepare_jira_drafts', 'daydiff_jira_list_deliveries', 'daydiff_jira_ready_worklogs', 'daydiff_jira_mark_logged',
    ]));
    expect(names.filter((name) => name.includes('jira')).sort()).toEqual([
      'daydiff_jira_list_deliveries', 'daydiff_jira_mark_logged', 'daydiff_jira_ready_worklogs', 'daydiff_prepare_jira_drafts',
    ]);
    for (const name of names) {
      expect(name).not.toMatch(/_(approve|reopen|discard|finalize|import|purge|delete)$/);
    }
    const listWork = tools.find((tool) => tool.name === 'daydiff_list_work');
    expect(listWork?.description).toMatch(/no raw transcript/i);
    const ready = tools.find((tool) => tool.name === 'daydiff_jira_ready_worklogs');
    expect(ready?.description).toMatch(/Jira MCP server/);
    const prepare = tools.find((tool) => tool.name === 'daydiff_prepare_jira_drafts');
    expect(prepare?.description).toMatch(/human approves/i);
    for (const tool of tools) expect(tool.annotations?.openWorldHint ?? false).toBe(false);
  });

  it('lists reviewed work without raw transcripts or paths and generates bilingual offline reports', async () => {
    const { client, service } = await setupMcp();
    service.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [fixturesRoot()] });
    const profiles = structured(await client.callTool({ name: 'daydiff_list_profiles', arguments: {} })) as { profiles: Array<{ id: string }>; restrictedToProfile: string };
    expect(profiles.profiles.map((profile) => profile.id)).toEqual(['work']);
    expect(profiles.restrictedToProfile).toBe('work');

    const cross = await client.callTool({ name: 'daydiff_list_work', arguments: { profileId: 'personal', date: WORK_DATE } });
    expect(cross.isError).toBe(true);
    expect((structured(cross).error as { code: string }).code).toBe('E_CROSS_PROFILE');

    const listedResult = await client.callTool({ name: 'daydiff_list_work', arguments: { profileId: 'work', date: WORK_DATE } });
    expect(listedResult.isError).not.toBe(true);
    const listed = structured(listedResult) as { selectionId: string; items: Array<{ issue: string | null; evidence: Array<Record<string, unknown>>; timeEntries: Array<{ confirmedSeconds: number | null }> }>; dataHandling: string };
    expect(listed.items).toHaveLength(3);
    expect(listed.items.find((item) => item.issue === 'APP-42')?.evidence).toHaveLength(2);
    expect(listed.selectionId).toMatch(/^sel_/);
    expect(listed.dataHandling).toMatch(/No raw transcripts/);
    const serialized = JSON.stringify(listedResult);
    expect(serialized).not.toContain('Personal planning');
    expect(serialized).not.toContain("Let's draft the customer portal");
    expect(serialized).not.toContain('fixtures/demo');
    expect(serialized).not.toContain('locator');
    expect(serialized).not.toContain('excerpt');

    const sources = structured(await client.callTool({ name: 'daydiff_sources', arguments: {} })) as { sources: Array<Record<string, unknown>> };
    expect(sources.sources).toHaveLength(5);
    expect(sources.sources.every((source) => !('locator' in source))).toBe(true);
    expect(JSON.stringify(sources)).not.toContain('fixtures/demo');

    const daily = await client.callTool({ name: 'daydiff_generate_report', arguments: { selectionId: listed.selectionId, audience: 'daily', locale: 'ro', format: 'markdown' } });
    expect(daily.isError).not.toBe(true);
    const report = structured(daily) as { content: string; locale: string; stale: boolean };
    expect(report.locale).toBe('ro');
    expect(report.content).toContain('Actualizare zilnică');
    expect(report.content).not.toContain('Personal planning');
    const dailyEn = structured(await client.callTool({ name: 'daydiff_generate_report', arguments: { selectionId: listed.selectionId, audience: 'daily', locale: 'en', format: 'markdown' } })) as { content: string };
    expect(dailyEn.content).toContain('Drafted the customer portal validation rules');
    const allocation = structured(await client.callTool({ name: 'daydiff_generate_report', arguments: { selectionId: listed.selectionId, audience: 'allocation', locale: 'en', format: 'csv' } })) as { content: string };
    expect(allocation.content).toContain('PENDING_REVIEW,,RON,');
    expect(allocation.content).not.toContain('Personal planning');
  });

  it('hands only human-approved worklogs to the agent and records when the agent logged them', async () => {
    const { client, jira } = await setupMcp();
    const listed = structured(await client.callTool({ name: 'daydiff_list_work', arguments: { date: WORK_DATE } })) as { selectionId: string };
    const preparedResult = await client.callTool({ name: 'daydiff_prepare_jira_drafts', arguments: { selectionId: listed.selectionId, locale: 'en' } });
    expect(preparedResult.isError).not.toBe(true);
    const prepared = structured(preparedResult) as { deliveries: Array<{ id: string; state: string; issueKey: string }>; approvalRequired: boolean };
    expect(prepared.approvalRequired).toBe(true);
    expect(prepared.deliveries.map((item) => item.issueKey).sort()).toEqual(['APP-42', 'OPS-17']);
    expect(prepared.deliveries.every((item) => item.state === 'DRAFT')).toBe(true);
    const target = prepared.deliveries.find((item) => item.issueKey === 'APP-42')!;

    const nothingYet = structured(await client.callTool({ name: 'daydiff_jira_ready_worklogs', arguments: {} })) as { ready: unknown[] };
    expect(nothingYet.ready).toHaveLength(0);
    const early = await client.callTool({ name: 'daydiff_jira_mark_logged', arguments: { deliveryId: target.id } });
    expect(early.isError).toBe(true);
    expect((structured(early).error as { code: string }).code).toBe('APPROVAL_REQUIRED');

    // Human approval happens outside MCP, in the local UI or CLI.
    jira.approveDelivery('work', target.id, 'local-ui-user');
    const ready = structured(await client.callTool({ name: 'daydiff_jira_ready_worklogs', arguments: {} })) as { ready: Array<{ deliveryId: string; worklog: Record<string, unknown> }> };
    expect(ready.ready).toHaveLength(1);
    expect(ready.ready[0]).toMatchObject({
      deliveryId: target.id,
      worklog: { issueKey: 'APP-42', started: '2027-01-08T07:00:00.000Z', timeSpent: '1h 30m', comment: 'Drafted the customer portal validation rules' },
    });

    const logged = structured(await client.callTool({ name: 'daydiff_jira_mark_logged', arguments: { deliveryId: target.id, jiraWorklogId: '20001' } })) as { alreadyLogged: boolean; delivery: { state: string; remoteId: string } };
    expect(logged.alreadyLogged).toBe(false);
    expect(logged.delivery).toMatchObject({ state: 'SUBMITTED', remoteId: '20001' });
    const after = structured(await client.callTool({ name: 'daydiff_jira_ready_worklogs', arguments: {} })) as { ready: unknown[] };
    expect(after.ready).toHaveLength(0);
    const again = structured(await client.callTool({ name: 'daydiff_jira_mark_logged', arguments: { deliveryId: target.id } })) as { alreadyLogged: boolean };
    expect(again.alreadyLogged).toBe(true);
  });
});

describe('MCP zero-config local setup', () => {
  it('starts stdio with no --db or --profile using a temp HOME canonical database and auto-selects the only profile', async () => {
    const home = tempDir('daydiff-mcp-home-');
    const cwd = tempDir('daydiff-mcp-cwd-');
    const canonical = join(home, '.daydiff', 'daydiff.sqlite');
    const seeded = new DaydiffService({ dbPath: canonical, clock: () => DEMO_NOW });
    seedDemo(seeded, fixturesRoot(), { dbPath: canonical });
    seeded.close();

    const { client } = await connectStdioCli(home, cwd);
    const profiles = structured(await client.callTool({ name: 'daydiff_list_profiles', arguments: {} })) as {
      profiles: Array<{ id: string }>; restrictedToProfile: string | null; autoSelectedProfile: string | null; setupRequired: boolean;
    };
    expect(profiles.profiles.map((profile) => profile.id)).toEqual(['work']);
    expect(profiles.restrictedToProfile).toBeNull();
    expect(profiles.autoSelectedProfile).toBe('work');
    expect(profiles.setupRequired).toBe(false);

    const listed = structured(await client.callTool({ name: 'daydiff_list_work', arguments: { date: WORK_DATE } })) as {
      items: unknown[]; profileId: string; selectionId: string;
    };
    expect(listed.profileId).toBe('work');
    expect(listed.items).toHaveLength(3);
    expect(listed.selectionId).toMatch(/^sel_/);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain('daydiff_generate_report');
    await client.close();
  });

  it('returns a helpful setup message when the canonical database has zero profiles', async () => {
    const home = tempDir('daydiff-mcp-empty-home-');
    const cwd = tempDir('daydiff-mcp-empty-cwd-');
    const { client } = await connectStdioCli(home, cwd);
    const profiles = structured(await client.callTool({ name: 'daydiff_list_profiles', arguments: {} })) as {
      profiles: unknown[]; setupRequired: boolean; setupGuidance: string;
    };
    expect(profiles.profiles).toEqual([]);
    expect(profiles.setupRequired).toBe(true);
    expect(profiles.setupGuidance).toMatch(/daydiff init/);
    const failed = await client.callTool({ name: 'daydiff_list_work', arguments: { date: WORK_DATE } });
    expect(failed.isError).toBe(true);
    expect((structured(failed).error as { code: string; message: string }).code).toBe('PROFILE_REQUIRED');
    expect((structured(failed).error as { message: string }).message).toMatch(/daydiff init/);
    expect((structured(failed).error as { message: string }).message).toMatch(/daydiff demo/);
    await client.close();
  });

  it('requires profileId when multiple profiles exist but accepts it as a tool argument', async () => {
    const home = tempDir('daydiff-mcp-multi-home-');
    const cwd = tempDir('daydiff-mcp-multi-cwd-');
    const canonical = join(home, '.daydiff', 'daydiff.sqlite');
    const seeded = new DaydiffService({ dbPath: canonical, clock: () => DEMO_NOW });
    seedDemo(seeded, fixturesRoot(), { dbPath: canonical });
    seeded.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [fixturesRoot()] });
    seeded.close();

    const { client } = await connectStdioCli(home, cwd);
    const profiles = structured(await client.callTool({ name: 'daydiff_list_profiles', arguments: {} })) as {
      profiles: Array<{ id: string }>; restrictedToProfile: string | null; autoSelectedProfile: string | null;
    };
    expect(profiles.profiles.map((profile) => profile.id).sort()).toEqual(['personal', 'work']);
    expect(profiles.restrictedToProfile).toBeNull();
    expect(profiles.autoSelectedProfile).toBeNull();
    const ambiguous = await client.callTool({ name: 'daydiff_list_work', arguments: { date: WORK_DATE } });
    expect(ambiguous.isError).toBe(true);
    const ambiguousError = structured(ambiguous).error as { code: string; message: string };
    expect(ambiguousError.code).toBe('PROFILE_REQUIRED');
    expect(ambiguousError.message).toMatch(/Multiple Daydiff profiles/);
    expect(ambiguousError.message).toMatch(/profileId/);

    const listed = structured(await client.callTool({ name: 'daydiff_list_work', arguments: { profileId: 'work', date: WORK_DATE } })) as {
      items: unknown[]; profileId: string;
    };
    expect(listed.profileId).toBe('work');
    expect(listed.items).toHaveLength(3);
    await client.close();
  });

  it('prints host configs with the automatic database/profile and no DB path, token, or env exports', () => {
    const home = tempDir('daydiff-mcp-config-home-');
    const env = isolatedEnv(home);
    const forbidden = /--db|--profile|daydiff\.sqlite|Bearer|token|DAYDIFF_|OPENAI_|ANTHROPIC_|Authorization/i;

    const generic = runCli(['mcp', 'config'], { env });
    expect(generic.status, generic.stderr).toBe(0);
    expect(JSON.parse(generic.stdout)).toEqual({ mcpServers: { daydiff: { command: 'daydiff', args: ['mcp'] } } });
    expect(generic.stdout).not.toMatch(forbidden);

    for (const host of ['claude-code', 'claude-desktop', 't3-code']) {
      const result = runCli(['mcp', 'config', '--host', host], { env });
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ mcpServers: { daydiff: { command: 'daydiff', args: ['mcp'] } } });
      expect(result.stdout).not.toMatch(forbidden);
    }

    const codex = runCli(['mcp', 'config', '--host', 'codex'], { env });
    expect(codex.status, codex.stderr).toBe(0);
    expect(codex.stdout).toContain('[mcp_servers.daydiff]');
    expect(codex.stdout).toContain('command = "daydiff"');
    expect(codex.stdout).toContain('args = ["mcp"]');
    expect(codex.stdout).not.toMatch(forbidden);

    const opencode = runCli(['mcp', 'config', '--host', 'opencode'], { env });
    expect(opencode.status, opencode.stderr).toBe(0);
    expect(JSON.parse(opencode.stdout)).toMatchObject({
      mcp: { daydiff: { type: 'local', command: ['daydiff', 'mcp'], enabled: true } },
    });
    expect(opencode.stdout).not.toMatch(forbidden);

    const out = join(tempDir('daydiff-mcp-config-out-'), 'mcp.json');
    const written = runCli(['mcp', 'config', '--host', 'generic', '--out', out], { env });
    expect(written.status, written.stderr).toBe(0);
    expect(existsSync(out)).toBe(true);
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual({ mcpServers: { daydiff: { command: 'daydiff', args: ['mcp'] } } });
    expect(readFileSync(out, 'utf8')).not.toMatch(forbidden);

    const help = runCli(['mcp', '--help'], { env });
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain('~/.daydiff/daydiff.sqlite');
    expect(help.stdout).toContain('daydiff mcp config');
    expect(help.stdout).toMatch(/no token/i);
    expect(help.stdout).toMatch(/no hosted/i);
  });
});

describe('MCP transports', () => {
  it('serves Streamable HTTP with bearer auth, Host/Origin checks, and a working MCP client', async () => {
    const service = new DaydiffService({ clock: () => DEMO_NOW });
    cleanups.push(() => service.close());
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const running = await startMcpHttpServer({ service, profileId: 'work', port: 0, token: 'mcp-test-token' });
    cleanups.push(() => running.close());
    expect(running.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    const health = await fetch(`http://127.0.0.1:${running.port}/health`);
    expect(health.status).toBe(200);
    const noAuth = await fetch(running.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(noAuth.status).toBe(401);
    const badOrigin = await fetch(running.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer mcp-test-token', Origin: 'http://evil.example' }, body: '{}',
    });
    expect(badOrigin.status).toBe(403);
    const wrongPath = await fetch(`http://127.0.0.1:${running.port}/other`, { headers: { Authorization: 'Bearer mcp-test-token' } });
    expect(wrongPath.status).toBe(404);

    const transport = new StreamableHTTPClientTransport(new URL(running.url), {
      requestInit: { headers: { Authorization: 'Bearer mcp-test-token' } },
    });
    const client = new Client({ name: 'http-test-client', version: '1.0.0' });
    await client.connect(transport);
    cleanups.push(() => client.close());
    const { tools } = await client.listTools();
    expect(tools.some((tool) => tool.name === 'daydiff_list_work')).toBe(true);
    const listed = structured(await client.callTool({ name: 'daydiff_list_work', arguments: { date: WORK_DATE } })) as { items: unknown[]; selectionId: string };
    expect(listed.items).toHaveLength(3);
    expect(listed.selectionId).toMatch(/^sel_/);
  });

  it('auto-generates an HTTP bearer token when no token is supplied', async () => {
    const service = makeService(DEMO_NOW);
    cleanups.push(() => service.close());
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const running = await startMcpHttpServer({ service, profileId: 'work', port: 0 });
    cleanups.push(() => running.close());
    expect(running.token.length).toBeGreaterThan(20);
    const noAuth = await fetch(running.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(noAuth.status).toBe(401);
    const authorized = await fetch(running.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${running.token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(authorized.status).toBe(200);
  });

  it('starts over stdio through the CLI without polluting stdout with diagnostics', async () => {
    const root = tempDir();
    const db = join(root, 'mcp.sqlite');
    const seeded = new DaydiffService({ dbPath: db, clock: () => DEMO_NOW });
    seedDemo(seeded, fixturesRoot(), { dbPath: db });
    seeded.close();
    const cli = resolve(process.cwd(), 'src/cli/main.ts');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', cli, 'mcp', '--db', db, '--profile', 'work'],
      cwd: process.cwd(), stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-test-client', version: '1.0.0' });
    await client.connect(transport);
    cleanups.push(() => client.close());
    const listed = structured(await client.callTool({ name: 'daydiff_list_work', arguments: { date: WORK_DATE } })) as { items: unknown[]; profileId: string };
    expect(listed.profileId).toBe('work');
    expect(listed.items).toHaveLength(3);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain('daydiff_generate_report');
    await client.close();
  });
});
