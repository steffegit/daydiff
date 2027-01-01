import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { startServer } from '../src/web/server.js';
import { DEMO_NOW, seedDemo } from '../src/demo/seed.js';
import { cleanupTemp, createWorkProfile, fixturesRoot, makeService, tempDir, writeFile, WORK_DATE } from './helpers.js';

afterEach(cleanupTemp);

const CLI = resolve(process.cwd(), 'src/cli/main.ts');

function cli(args: string[], cwd = process.cwd()): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd, encoding: 'utf8', timeout: 20_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('CLI contract', () => {
  it('runs the worked demo, list, bilingual daily, worklog draft and allocation CSV noninteractively', () => {
    const db = join(tempDir(), 'demo.sqlite');
    const demo = cli(['demo', '--no-serve', '--db', db]);
    expect(demo.status, demo.stderr).toBe(0);
    const demoJson = JSON.parse(demo.stdout) as Record<string, unknown>;
    expect(demoJson).toMatchObject({ schemaVersion: '1.0.0', profileId: 'work', confirmedMinutes: 165, estimatedCost: '330.00', jiraDrafts: 2, jiraMinutes: 135, allocationRows: 3 });

    const list = cli(['list', '--profile', 'work', '--db', db, '--json', '--now', DEMO_NOW]);
    expect(list.status, list.stderr).toBe(0);
    const listed = JSON.parse(list.stdout) as { schemaVersion: string; profileId: string; window: { start: string; end: string }; coverage: unknown[]; items: Array<{ issue: string | null; excluded: boolean; title: string }>; warnings: string[]; nextCursor: null; selectionId: string };
    expect(listed.schemaVersion).toBe('1.0.0');
    expect(listed.profileId).toBe('work');
    expect(listed.window.start).toBe('2027-01-07T22:00:00.000Z');
    expect(listed.coverage).toHaveLength(5);
    expect(listed.items).toHaveLength(3);
    expect(listed.items.every((item) => !item.excluded)).toBe(true);
    expect(listed.nextCursor).toBeNull();
    expect(listed.selectionId).toMatch(/^sel_/);

    const selection = listed.selectionId;
    const dailyEn = cli(['daily', '--profile', 'work', '--selection', selection, '--lang', 'en', '--db', db, '--json']);
    expect(dailyEn.status, dailyEn.stderr).toBe(0);
    const enReport = JSON.parse(dailyEn.stdout) as { content: string; locale: string; audience: string };
    expect(enReport.audience).toBe('daily');
    expect(enReport.content).toContain('Drafted the customer portal validation rules');

    const dailyRo = cli(['daily', '--profile', 'work', '--selection', selection, '--lang', 'ro', '--db', db]);
    expect(dailyRo.status, dailyRo.stderr).toBe(0);
    expect(dailyRo.stdout).toContain('Actualizare zilnică');
    const dailyRoPlain = cli(['daily', '--profile', 'work', '--selection', selection, '--lang', 'ro', '--no-diacritics', '--db', db]);
    expect(dailyRoPlain.stdout).toContain('Actualizare zilnica');
    expect(dailyRoPlain.stdout).toContain('Mai trebuie sa verific remedierea exportului.');

    const worklog = cli(['worklog', '--profile', 'work', '--selection', selection, '--draft', '--json', '--db', db]);
    expect(worklog.status, worklog.stderr).toBe(0);
    const drafts = JSON.parse(worklog.stdout) as { sent: boolean; drafts: Array<{ issueKey: string; durationSeconds: number; destination: string; approvalRequired: boolean }>; warnings: string[] };
    expect(drafts.sent).toBe(false);
    expect(drafts.drafts.map((draft) => draft.issueKey).sort()).toEqual(['APP-42', 'OPS-17']);
    expect(drafts.drafts.reduce((sum, draft) => sum + draft.durationSeconds, 0)).toBe(8100);
    expect(drafts.drafts.every((draft) => draft.destination === 'jira-local-draft' && draft.approvalRequired)).toBe(true);
    expect(drafts.warnings.join(' ')).toContain('1800 seconds');

    const csv = cli(['export', '--profile', 'work', '--selection', selection, '--format', 'allocation-csv', '--db', db]);
    expect(csv.status, csv.stderr).toBe(0);
    const lines = csv.stdout.trim().split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('approved_treatment,currency,estimated_cost,evidence_refs');
    expect(lines.slice(1).every((line) => line.includes('PENDING_REVIEW,,RON,'))).toBe(true);
    const excel = cli(['export', '--profile', 'work', '--selection', selection, '--format', 'allocation-csv', '--excel', '--db', db]);
    expect(excel.stdout.charCodeAt(0)).toBe(0xFEFF);
  });

  it('initializes a profile, imports a CSV with explicit invocation consent, and emits documented error codes', () => {
    const root = tempDir();
    const db = join(root, 'cli.sqlite');
    const csv = writeFile(join(root, 'activity.csv'), 'external_id,date,title,project,issue,minutes,notes\na1,2027-01-08,Drafted the checklist,Acme,,30,Offline work\n');
    const init = cli(['init', '--profile', 'analyst', '--timezone', 'Europe/Bucharest', '--root', root, '--client-boundary', 'Acme', '--db', db]);
    expect(init.status, init.stderr).toBe(0);
    expect((JSON.parse(init.stdout) as { profile: { timezone: string; kind: string } }).profile).toMatchObject({ timezone: 'Europe/Bucharest', kind: 'work' });

    const imported = cli(['import', '--profile', 'analyst', '--type', 'activity-csv', csv, '--db', db]);
    expect(imported.status, imported.stderr).toBe(0);
    expect(JSON.parse(imported.stdout)).toMatchObject({ imported: 1, duplicates: 0, quarantined: 0 });

    const repeated = cli(['import', '--profile', 'analyst', '--type', 'activity-csv', csv, '--db', db]);
    expect(JSON.parse(repeated.stdout)).toMatchObject({ imported: 0, duplicates: 1 });

    const unattended = cli(['import', '--profile', 'analyst', '--type', 'activity-csv', csv, '--unattended', '--db', db]);
    expect(unattended.status).toBe(1);
    expect(unattended.stderr).toContain('[E_CONSENT]');
    expect(unattended.stdout).toBe('');

    const missingSelection = cli(['daily', '--profile', 'analyst', '--db', db]);
    expect(missingSelection.status).toBe(1);
    expect(missingSelection.stderr).toContain('[E_USAGE]');

    const unknownProfile = cli(['sources', '--profile', 'missing', '--db', db]);
    expect(unknownProfile.status).toBe(1);
    expect(unknownProfile.stderr).toContain('[E_PROFILE_NOT_FOUND]');

    const badPolicy = writeFile(join(root, 'bad-policy.json'), JSON.stringify({ schemaVersion: '9', version: 'X' }));
    const policy = cli(['import', '--profile', 'analyst', '--type', 'policy', badPolicy, '--db', db]);
    expect(policy.status).toBe(1);
    expect(policy.stderr).toContain('[E_POLICY]');

    const list = cli(['list', '--profile', 'analyst', '--db', db, '--now', DEMO_NOW, '--start', '2027-01-07T22:00:00.000Z', '--end', '2027-01-08T22:00:00.000Z', '--json']);
    expect(list.status, list.stderr).toBe(0);
    const parsed = JSON.parse(list.stdout) as { selectionId: string; items: Array<{ title: string; timeEntries: Array<{ proposedSeconds: number; confirmedSeconds: number | null }> }> };
    expect(parsed.items[0]?.title).toBe('Drafted the checklist');
    expect(parsed.items[0]?.timeEntries[0]).toMatchObject({ proposedSeconds: 1800, confirmedSeconds: null });
    const stale = cli(['daily', '--profile', 'analyst', '--selection', parsed.selectionId, '--db', db]);
    expect(stale.status).toBe(0);
    const help = cli(['--help']);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('E_SELECTION_STALE');
    expect(help.stdout).toContain('Usage: daydiff <command>');
  });
});

describe('loopback review server security', () => {
  it('enforces token, origin, and loopback binding and serves review APIs', async () => {
    const service = makeService(DEMO_NOW);
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const webRoot = tempDir('daydiff-web-');
    writeFile(join(webRoot, 'index.html'), '<!doctype html><title>Daydiff test</title>');
    const running = await startServer({ service, profileId: 'work', port: 0, token: 'test-session-token', webRoot });
    try {
      expect(running.url.startsWith('http://127.0.0.1:')).toBe(true);
      const health = await fetch(`http://127.0.0.1:${running.port}/health`);
      expect(health.status).toBe(200);

      const noToken = await fetch(`http://127.0.0.1:${running.port}/api/state?profileId=work&date=${WORK_DATE}`);
      expect(noToken.status).toBe(401);

      const badOrigin = await fetch(`http://127.0.0.1:${running.port}/api/selection`, {
        method: 'POST', headers: { 'X-Daydiff-Token': 'test-session-token', Origin: 'http://evil.example', 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'work', evidenceIds: [] }),
      });
      expect(badOrigin.status).toBe(403);

      const goodOrigin = await fetch(`http://127.0.0.1:${running.port}/api/state?profileId=work&date=${WORK_DATE}`, {
        headers: { 'X-Daydiff-Token': 'test-session-token', Origin: `http://127.0.0.1:${running.port}` },
      });
      expect(goodOrigin.status).toBe(200);
      expect(goodOrigin.headers.get('content-security-policy')).toContain("default-src 'self'");
      const state = await goodOrigin.json() as { summary: { confirmedSeconds: number }; selection: { id: string } };
      expect(state.summary.confirmedSeconds).toBe(9900);

      const report = await fetch(`http://127.0.0.1:${running.port}/api/report`, {
        method: 'POST', headers: { 'X-Daydiff-Token': 'test-session-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'work', selectionId: state.selection.id, audience: 'worklog', locale: 'en', format: 'json' }),
      });
      expect(report.status).toBe(200);
      const reportBody = await report.json() as { content: string };
      expect(JSON.parse(reportBody.content)).toMatchObject({ sent: false });

      const badPath = await fetch(`http://127.0.0.1:${running.port}/..%2f..%2fetc%2fpasswd`);
      expect([403, 404]).toContain(badPath.status);

      const cross = await fetch(`http://127.0.0.1:${running.port}/api/report`, {
        method: 'POST', headers: { 'X-Daydiff-Token': 'test-session-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: 'work', selectionId: 'sel_missing', audience: 'daily', locale: 'en', format: 'markdown' }),
      });
      expect(cross.status).toBe(404);
    } finally {
      await running.close();
      service.close();
    }
  });
});
