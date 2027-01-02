import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { DaydiffService } from '../src/app/service.js';
import { runAgentCli } from '../src/agent/cli.js';
import { AGENT_TOOLS, cliName } from '../src/agent/tools.js';
import { DEMO_NOW, seedDemo } from '../src/demo/seed.js';
import { JiraService } from '../src/integrations/jira-service.js';
import { createDaydiffMcpServer } from '../src/mcp/server.js';
import { cleanupTemp, fixturesRoot, tempDir, WORK_DATE } from './helpers.js';

const CLI = resolve(process.cwd(), 'src/cli/main.ts');
const TSX_LOADER = import.meta.resolve('tsx');

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  cleanupTemp();
});

/** A file-backed demo database, so each CLI call opens and closes it like a real process would. */
function demoDb(): string {
  const dbPath = join(tempDir('daydiff-agent-'), 'daydiff.sqlite');
  const service = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
  seedDemo(service, fixturesRoot(), { dbPath });
  service.close();
  return dbPath;
}

function agent(dbPath: string, args: string[], stdin?: string): { code: number; json: Record<string, unknown>; stdout: string; stderr: string } {
  let stdout = '';
  let stderr = '';
  const code = runAgentCli(args, {
    stdout: (text) => { stdout += text; },
    stderr: (text) => { stderr += text; },
    ...(stdin !== undefined ? { readStdin: () => stdin } : {}),
    openService: () => new DaydiffService({ dbPath, clock: () => DEMO_NOW }),
  });
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(stdout) as Record<string, unknown>; } catch { /* plain-text output */ }
  return { code, json, stdout, stderr };
}

describe('daydiff agent: the MCP tools as shell commands', () => {
  it('serves exactly the same tools as the MCP server, with no approval or destructive tools', async () => {
    const service = new DaydiffService({ clock: () => DEMO_NOW });
    cleanups.push(() => service.close());
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const server = createDaydiffMcpServer({ service });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: 'parity', version: '1.0.0' });
    await client.connect(clientTransport);
    cleanups.push(() => client.close());
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(AGENT_TOOLS.map((tool) => tool.name).sort());

    const listed = agent(demoDb(), ['tools', '--json']);
    const commands = (listed.json.tools as Array<{ name: string; command: string; inputSchema: { properties?: object } }>);
    expect(commands.map((tool) => tool.name).sort()).toEqual(AGENT_TOOLS.map((tool) => tool.name).sort());
    expect(commands.find((tool) => tool.name === 'daydiff_list_work')?.command).toBe('daydiff agent list-work');
    for (const tool of AGENT_TOOLS) expect(cliName(tool.name)).not.toMatch(/approve|import|delete|purge|finalize|discard/);
  });

  it('prints a guide and per-tool help that an agent can follow', () => {
    const dbPath = demoDb();
    const guide = agent(dbPath, []);
    expect(guide.code).toBe(0);
    expect(guide.stdout).toContain('daydiff agent list-work --date');
    expect(guide.stdout).toContain('You cannot approve them');
    expect(guide.stdout).toContain('jira-mark-logged');
    const help = agent(dbPath, ['generate-report', '--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('--selection-id <string>');
    expect(help.stdout).toMatch(/--audience <daily\|weekly\|handover\|client\|worklog\|timesheet\|allocation>\s+required/);
    expect(help.stdout).toMatch(/--excel\s+optional/);
  });

  it('lists work and writes reports with flags, JSON input or stdin, matching MCP results', () => {
    const dbPath = demoDb();
    const listed = agent(dbPath, ['list-work', '--date', WORK_DATE]);
    expect(listed.code).toBe(0);
    expect(listed.json.items).toHaveLength(3);
    expect(String(listed.json.selectionId)).toMatch(/^sel_/);
    expect(listed.stdout).not.toContain('Personal planning');
    expect(listed.stdout).not.toContain('fixtures/demo');
    const selectionId = String(listed.json.selectionId);

    const byFlags = agent(dbPath, ['generate-report', '--selection-id', selectionId, '--audience', 'daily']);
    expect(byFlags.code).toBe(0);
    expect(String(byFlags.json.content)).toContain('Drafted the customer portal validation rules');

    const byJson = agent(dbPath, ['daydiff_generate_report', '--input', JSON.stringify({ selectionId, audience: 'allocation', format: 'csv' })]);
    expect(String(byJson.json.content)).toContain('PENDING_REVIEW,,RON,');
    const byStdin = agent(dbPath, ['generate-report', '--input', '-'], JSON.stringify({ selectionId, audience: 'daily', locale: 'ro' }));
    expect(byStdin.json.locale).toBe('ro');

    const yesterday = agent(dbPath, ['list-work', '--yesterday']);
    expect(yesterday.code).toBe(0);
    expect(yesterday.json.window).toBeTruthy();
  });

  it('returns structured errors with exit code 2 for usage problems and 1 for everything else', () => {
    const dbPath = demoDb();
    const unknownTool = agent(dbPath, ['approve-worklog']);
    expect(unknownTool.code).toBe(2);
    expect(unknownTool.json.error).toMatchObject({ code: 'E_USAGE' });
    const unknownField = agent(dbPath, ['list-work', '--dat', WORK_DATE]);
    expect(unknownField.code).toBe(2);
    expect((unknownField.json.error as { message: string }).message).toContain('--date');
    const invalid = agent(dbPath, ['generate-report', '--selection-id', 'sel_x', '--audience', 'everyone']);
    expect(invalid.code).toBe(2);
    expect(invalid.json.error).toMatchObject({ code: 'E_VALIDATION' });
    const badJson = agent(dbPath, ['list-work', '--input', '{nope']);
    expect(badJson.code).toBe(2);
    const missing = agent(dbPath, ['generate-report', '--selection-id', 'sel_missing', '--audience', 'daily']);
    expect(missing.code).toBe(1);
    expect(missing.json.error).toMatchObject({ code: 'E_SELECTION_NOT_FOUND' });
    expect(missing.stderr).toContain('[E_SELECTION_NOT_FOUND]');
  });

  it('pins a profile with --profile and asks for one when several exist', () => {
    const dbPath = demoDb();
    const setup = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    setup.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [fixturesRoot()] });
    setup.close();
    const ambiguous = agent(dbPath, ['list-work', '--date', WORK_DATE]);
    expect(ambiguous.json.error).toMatchObject({ code: 'PROFILE_REQUIRED' });
    expect(agent(dbPath, ['list-work', '--date', WORK_DATE, '--profile', 'work']).json.items).toHaveLength(3);
    expect(agent(dbPath, ['list-work', '--date', WORK_DATE, '--profile-id', 'work']).json.items).toHaveLength(3);
    const crossed = agent(dbPath, ['list-work', '--profile', 'work', '--profile-id', 'personal']);
    expect(crossed.json.error).toMatchObject({ code: 'E_CROSS_PROFILE' });
  });

  it('runs the Jira handoff without an approve command and records the CLI agent as reporter', () => {
    const dbPath = demoDb();
    const selectionId = String(agent(dbPath, ['list-work', '--date', WORK_DATE]).json.selectionId);
    const drafts = agent(dbPath, ['prepare-jira-drafts', '--selection-id', selectionId]).json.deliveries as Array<{ id: string; issueKey: string }>;
    const target = drafts.find((item) => item.issueKey === 'APP-42')!;
    expect(agent(dbPath, ['jira-ready-worklogs']).json.ready).toEqual([]);
    expect(agent(dbPath, ['jira-mark-logged', '--delivery-id', target.id]).json.error).toMatchObject({ code: 'APPROVAL_REQUIRED' });

    const human = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    new JiraService({ repo: human.repo }).approveDelivery('work', target.id, 'local-ui-user');
    human.close();

    const ready = agent(dbPath, ['jira-ready-worklogs']).json.ready as Array<{ deliveryId: string; worklog: { timeSpent: string } }>;
    expect(ready).toEqual([expect.objectContaining({ deliveryId: target.id, worklog: expect.objectContaining({ timeSpent: '1h 30m' }) })]);
    const logged = agent(dbPath, ['jira-mark-logged', '--delivery-id', target.id, '--jira-worklog-id', '20001']);
    expect(logged.json.delivery).toMatchObject({ state: 'SUBMITTED', remoteId: '20001' });

    const check = new DaydiffService({ dbPath, clock: () => DEMO_NOW });
    const events = new JiraService({ repo: check.repo }).listEvents('work', target.id);
    check.close();
    expect(events.at(-1)).toMatchObject({ event: 'LOGGED', detail: { jiraWorklogId: '20001', reportedBy: 'cli-agent' } });
  });

  it('works through the real daydiff binary with --db', () => {
    const dbPath = demoDb();
    const result = spawnSync(process.execPath, ['--import', TSX_LOADER, CLI, 'agent', 'list-work', '--date', WORK_DATE, '--db', dbPath], { encoding: 'utf8', timeout: 20_000 });
    expect(result.status, result.stderr).toBe(0);
    expect((JSON.parse(result.stdout) as { items: unknown[] }).items).toHaveLength(3);
    const failed = spawnSync(process.execPath, ['--import', TSX_LOADER, CLI, 'agent', 'nope', '--db', dbPath], { encoding: 'utf8', timeout: 20_000 });
    expect(failed.status).toBe(2);
    expect((JSON.parse(failed.stdout) as { error: { code: string } }).error.code).toBe('E_USAGE');
  });
});
