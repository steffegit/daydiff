import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { startServer } from '../src/web/server.js';
import { providerDefinitions, providerPathContext, providerStatuses, getProviderDefinition } from '../src/providers/registry.js';
import { cleanupTemp, createWorkProfile, makeService, tempDir, writeFile, WORK_DATE } from './helpers.js';

afterEach(() => {
  cleanupTemp();
  vi.unstubAllEnvs();
});

function stubHome(home: string): void {
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
}

function claudeSession(sessionId: string, issue: string, title: string): string {
  return [
    JSON.stringify({ type: 'user', sessionId, timestamp: '2027-01-08T09:00:00+02:00', message: { role: 'user', content: `${title} ${issue}` } }),
    JSON.stringify({ type: 'assistant', sessionId, timestamp: '2027-01-08T09:05:00+02:00', message: { role: 'assistant', content: `Worked on ${issue}.` } }),
  ].join('\n') + '\n';
}

describe('provider registry and availability-only detection', () => {
  it('defines all major providers with metadata, candidates and explicit reader status', () => {
    const context = providerPathContext({ home: '/tmp/daydiff-home', env: {}, platform: 'linux' });
    const definitions = providerDefinitions();
    const ids = definitions.map((definition) => definition.id);
    expect(ids).toEqual(expect.arrayContaining([
      'claude-code', 'codex', 't3-code', 'opencode', 'cursor', 'muse',
      'github-copilot', 'kiro', 'antigravity', 'grok', 'pi', 'gemini-cli', 'aider', 'zed', 'windsurf',
    ]));
    for (const definition of definitions) {
      expect(definition.label.length).toBeGreaterThan(1);
      expect(definition.brandIconKey).toBe(definition.id);
      expect(definition.description.length).toBeGreaterThan(10);
      expect(definition.cloudChatsAccessible).toBe(false);
      expect(definition.candidates(context).length).toBeGreaterThan(0);
      for (const candidate of definition.candidates(context)) {
        expect(isAbsolute(candidate.path)).toBe(true);
        expect(candidate.label.length).toBeGreaterThan(0);
      }
      if (definition.reader.status === 'local-adapter') {
        expect(definition.reader.sourceType).not.toBeNull();
        expect(definition.reader.parserVersion).not.toBeNull();
      } else {
        expect(definition.reader.sourceType).toBeNull();
        expect(definition.reader.parserVersion).toBeNull();
        expect(definition.reader.manualImport.length).toBeGreaterThan(10);
      }
      expect(definition.reader.whatWouldBeRead.length).toBeGreaterThan(10);
    }
    expect(getProviderDefinition('claude-code')?.reader.sourceType).toBe('claude-code');
    expect(getProviderDefinition('codex')?.reader.sourceType).toBe('codex');
    expect(getProviderDefinition('opencode')?.reader.sourceType).toBe('opencode');
    expect(getProviderDefinition('github-copilot')?.reader.sourceType).toBe('github-copilot');
    expect(getProviderDefinition('pi')?.reader.sourceType).toBe('pi');
    expect(getProviderDefinition('cursor')?.reader.sourceType).toBe('cursor');
    expect(getProviderDefinition('gemini-cli')?.reader.sourceType).toBe('gemini-cli');
    expect(getProviderDefinition('aider')?.reader.sourceType).toBe('aider');
    expect(getProviderDefinition('zed')?.reader.sourceType).toBe('zed');
    expect(getProviderDefinition('windsurf')?.reader.status).toBe('detection-only');
    expect(getProviderDefinition('t3-code')?.reader.status).toBe('detection-only');
  });

  it('checks only path availability and reports authorization without reading content', () => {
    const home = tempDir();
    const context = providerPathContext({ home, env: { HOME: home }, platform: 'linux' });
    // A malformed session file exists, but detection must only stat the directory.
    writeFile(join(home, '.claude', 'projects', 'malformed.jsonl'), '{"not":"a session"}\n');
    mkdirSync(join(home, '.local', 'share', 'opencode'), { recursive: true });
    const statuses = providerStatuses({
      context,
      authorizedRoots: [join(home, '.claude', 'projects')],
      preferences: [],
      sources: [],
    });
    const byId = new Map(statuses.map((status) => [status.id, status]));
    expect(byId.get('claude-code')?.available).toBe(true);
    expect(byId.get('claude-code')?.candidates.find((candidate) => candidate.id === 'projects')?.authorized).toBe(true);
    expect(byId.get('opencode')?.available).toBe(true);
    expect(byId.get('opencode')?.candidates[0]?.authorized).toBe(false);
    expect(byId.get('codex')?.available).toBe(false);
    expect(byId.get('cursor')?.available).toBe(false);
    expect(byId.get('cursor')?.enabled).toBe(false);
    expect(byId.get('t3-code')?.reader.status).toBe('detection-only');
    // Every provider starts disabled when there is no preference and no imported source.
    expect(statuses.every((status) => status.enabled === false)).toBe(true);
  });
});

describe('provider preferences and consent-aware import', () => {
  it('persists preferences per profile and toggles existing provider sources', () => {
    const home = tempDir();
    stubHome(home);
    const dbPath = join(tempDir(), 'providers.sqlite');
    writeFile(join(home, '.claude', 'projects', 'session-a.jsonl'), claudeSession('claude-a', 'APP-42', 'Draft the portal validation rules'));
    const service = makeService('2027-01-11T07:55:00.000Z', dbPath);
    createWorkProfile(service, home);
    try {
      expect(() => service.importProvider('work', 'claude-code', { consent: false })).toThrow(/consent/i);
      const imported = service.importProvider('work', 'claude-code', { consent: true });
      expect(imported.providerId).toBe('claude-code');
      expect(imported.imported).toBe(1);
      expect(imported.locator).toBe(realpathSync(join(home, '.claude', 'projects')));

      const catalog = service.providerCatalog('work');
      const claude = catalog.providers.find((provider) => provider.id === 'claude-code');
      expect(claude).toMatchObject({ enabled: true, consented: true, available: true });
      expect(claude?.sources).toHaveLength(1);
      expect(claude?.sources[0]?.enabled).toBe(true);

      service.setProviderPreference('work', 'claude-code', { enabled: false });
      expect(service.repo.listSources('work')[0]?.enabled).toBe(false);
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(0);
      service.setProviderPreference('work', 'claude-code', { enabled: true });
      expect(service.repo.listSources('work')[0]?.enabled).toBe(true);
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(1);
    } finally {
      service.close();
    }

    const reopened = makeService('2027-01-11T07:55:00.000Z', dbPath);
    try {
      const claude = reopened.providerCatalog('work').providers.find((provider) => provider.id === 'claude-code');
      expect(claude).toMatchObject({ enabled: true, consented: true });
      expect(claude?.preference?.locator).toBe(realpathSync(join(home, '.claude', 'projects')));
      expect(reopened.repo.listProviderPreferences('work')).toHaveLength(1);
    } finally {
      reopened.close();
    }
  });

  it('canonicalizes consented provider paths, rejects escapes, and avoids duplicate imports', () => {
    const home = tempDir();
    stubHome(home);
    const outside = tempDir('daydiff-provider-outside-');
    writeFile(join(outside, 'session.jsonl'), claudeSession('outside-1', 'OPS-17', 'Outside secret'));
    mkdirSync(join(home, '.claude'), { recursive: true });
    symlinkSync(outside, join(home, '.claude', 'projects'));
    const service = makeService();
    createWorkProfile(service, home, { authorizedRoots: [] });
    try {
      expect(() => service.importProvider('work', 'claude-code', { consent: true })).toThrow(/canonical roots/i);
      expect(service.repo.listEvidence('work')).toHaveLength(0);

      const arbitrary = writeFile(join(home, 'other', 'note.md'), '# Note\n\nnot a provider path');
      expect(() => service.importProvider('work', 'text' as never, { consent: true })).toThrow(/Unknown provider/i);
      expect(() => service.importProvider('work', 'opencode', { consent: true, locator: arbitrary })).toThrow(/unavailable|canonical roots/i);
    } finally {
      service.close();
    }

    const home2 = tempDir();
    stubHome(home2);
    const folder = join(home2, '.claude', 'projects');
    writeFile(join(folder, 'session-a.jsonl'), claudeSession('claude-a', 'APP-42', 'Draft the portal validation rules'));
    const service2 = makeService();
    createWorkProfile(service2, home2, { authorizedRoots: [] });
    try {
      const first = service2.importProvider('work', 'claude-code', { consent: true });
      expect(first.imported).toBe(1);
      expect(service2.repo.requireProfile('work').authorizedRoots).toContain(realpathSync(folder));
      const second = service2.importProvider('work', 'claude-code', { consent: true });
      expect(second.imported).toBe(0);
      expect(second.duplicates).toBe(1);
      expect(service2.repo.listEvidence('work')).toHaveLength(1);
      expect(service2.repo.listActivities('work')).toHaveLength(1);
    } finally {
      service2.close();
    }
  });

  it('explicitly reports detection-only providers and never pretends cloud chats are accessible', () => {
    const home = tempDir();
    stubHome(home);
    mkdirSync(join(home, '.codeium', 'windsurf'), { recursive: true });
    mkdirSync(join(home, '.t3', 'userdata'), { recursive: true });
    const service = makeService();
    createWorkProfile(service, home);
    try {
      const catalog = service.providerCatalog('work');
      const windsurf = catalog.providers.find((provider) => provider.id === 'windsurf');
      expect(windsurf).toMatchObject({ available: true, enabled: false, cloudChatsAccessible: false });
      expect(windsurf?.reader.status).toBe('detection-only');
      const preview = service.providerPreview('work', 'windsurf');
      expect(preview).toMatchObject({ detectionOnly: true, available: true });
      expect(preview.manualImport).toMatch(/Markdown|CSV|text/i);
      expect(() => service.importProvider('work', 'windsurf', { consent: true })).toThrow(/detection-only/i);
      const t3 = service.providerCatalog('work').providers.find((provider) => provider.id === 't3-code');
      expect(t3?.available).toBe(true);
      expect(t3?.reader.status).toBe('detection-only');
    } finally {
      service.close();
    }
  });
});

describe('new local agent readers parse sanitized fixtures', () => {
  it('imports OpenCode SQLite messages once, ignores non-message rows, and redacts secrets', () => {
    const home = tempDir();
    stubHome(home);
    const dataDir = join(home, '.local', 'share', 'opencode');
    mkdirSync(dataDir, { recursive: true });
    const db = new Database(join(dataDir, 'opencode.db'));
    db.exec(`CREATE TABLE session_message (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
      seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL
    )`);
    const insert = db.prepare('INSERT INTO session_message(id,session_id,type,seq,time_created,time_updated,data) VALUES (?,?,?,?,?,?,?)');
    insert.run('msg_u1', 'ses_opencode_1', 'user', 1, Date.parse('2027-01-08T09:00:00+02:00'), Date.parse('2027-01-08T09:00:00+02:00'),
      JSON.stringify({ time: { created: Date.parse('2027-01-08T09:00:00+02:00') }, text: 'Investigate APP-42 export. Contact me@example.com' }));
    insert.run('msg_a1', 'ses_opencode_1', 'assistant', 2, Date.parse('2027-01-08T09:05:00+02:00'), Date.parse('2027-01-08T09:05:00+02:00'),
      JSON.stringify({ time: { created: Date.parse('2027-01-08T09:05:00+02:00') }, content: [{ type: 'text', text: 'Drafted the fix with token sk-1234567890abcdef.' }] }));
    insert.run('msg_tool', 'ses_opencode_1', 'tool', 3, Date.parse('2027-01-08T09:06:00+02:00'), Date.parse('2027-01-08T09:06:00+02:00'),
      JSON.stringify({ time: { created: Date.parse('2027-01-08T09:06:00+02:00') }, content: 'tool output ignored' }));
    insert.run('msg_bad', 'ses_opencode_1', 'assistant', 4, Date.parse('2027-01-08T09:07:00+02:00'), Date.parse('2027-01-08T09:07:00+02:00'), '{invalid');
    db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT NOT NULL, directory TEXT NOT NULL)');
    db.prepare('INSERT INTO session(id,title,directory) VALUES (?,?,?)').run('ses_opencode_1', 'APP-42 export fix', '/home/ana/portal');
    db.close();

    const service = makeService();
    createWorkProfile(service, home);
    try {
      const result = service.importProvider('work', 'opencode', { consent: true });
      expect(result.imported).toBe(1);
      expect(result.quarantined).toBe(1);
      expect(result.coverage.partial).toBe(true);
      const evidence = service.repo.listEvidence('work')[0]!;
      expect(evidence.nativeId).toBe('ses_opencode_1');
      expect(evidence.title).toBe('APP-42 export fix');
      expect(evidence.evidenceType).toBe('agent-thread');
      expect(evidence.issue).toBe('APP-42');
      expect(evidence.metadata.parts).toHaveLength(2);
      expect(evidence.excerpt).not.toContain('me@example.com');
      expect(evidence.excerpt).not.toContain('sk-1234567890abcdef');
      const again = service.importProvider('work', 'opencode', { consent: true });
      expect(again.imported).toBe(0);
      expect(again.duplicates).toBe(1);
      expect(service.repo.listActivities('work')).toHaveLength(1);
    } finally {
      service.close();
    }
  });

  it('imports OpenCode legacy JSON message and part files', () => {
    const home = tempDir();
    stubHome(home);
    const dataDir = join(home, '.local', 'share', 'opencode');
    writeFile(join(dataDir, 'storage', 'message', 'ses_legacy', 'msg_u1.json'), JSON.stringify({
      id: 'msg_u1', sessionID: 'ses_legacy', role: 'user', time: { created: Date.parse('2027-01-08T10:00:00+02:00') },
    }));
    writeFile(join(dataDir, 'storage', 'part', 'msg_u1', 'part_1.json'), JSON.stringify({ type: 'text', text: 'Draft OPS-17 export plan.' }));
    writeFile(join(dataDir, 'storage', 'message', 'ses_legacy', 'msg_a1.json'), JSON.stringify({
      id: 'msg_a1', sessionID: 'ses_legacy', role: 'assistant', time: { created: Date.parse('2027-01-08T10:05:00+02:00') },
      content: 'Drafted the plan.',
    }));
    const service = makeService();
    createWorkProfile(service, home);
    try {
      const result = service.importProvider('work', 'opencode', { consent: true });
      expect(result.imported).toBe(1);
      const evidence = service.repo.listEvidence('work')[0]!;
      expect(evidence.nativeId).toBe('ses_legacy');
      expect(evidence.issue).toBe('OPS-17');
      expect(evidence.metadata.parts).toHaveLength(2);
      expect(evidence.metadata.parts?.map((part) => part.text).join(' ')).toContain('Draft OPS-17 export plan');
    } finally {
      service.close();
    }
  });

  it('imports GitHub Copilot CLI session-state events and ignores usage events', () => {
    const home = tempDir();
    stubHome(home);
    const folder = join(home, '.copilot', 'session-state', 'copilot-session-1');
    writeFile(join(folder, 'events.jsonl'), [
      JSON.stringify({ type: 'session.start', timestamp: '2027-01-08T09:00:00+02:00', data: { sessionId: 'copilot-session-1' } }),
      JSON.stringify({ type: 'user.message', id: 'm1', timestamp: '2027-01-08T09:00:00+02:00', data: { content: 'Investigate APP-42 deployment checklist. Email me@example.com' } }),
      JSON.stringify({ type: 'assistant.message', id: 'm2', timestamp: '2027-01-08T09:05:00+02:00', data: { content: [{ type: 'text', text: 'Drafted the checklist with token sk-abcdef1234567890.' }] } }),
      JSON.stringify({ type: 'session.usage_record', id: 'usage-1', timestamp: '2027-01-08T09:06:00+02:00', data: { usage: { model: 'claude' } } }),
    ].join('\n') + '\n');
    const service = makeService();
    createWorkProfile(service, home);
    try {
      const result = service.importProvider('work', 'github-copilot', { consent: true });
      expect(result.imported).toBe(1);
      const evidence = service.repo.listEvidence('work')[0]!;
      expect(evidence.nativeId).toBe('copilot-session-1');
      expect(evidence.issue).toBe('APP-42');
      expect(evidence.metadata.parts).toHaveLength(2);
      expect(evidence.excerpt).not.toContain('me@example.com');
      expect(evidence.excerpt).not.toContain('sk-abcdef1234567890');
      const again = service.importProvider('work', 'github-copilot', { consent: true });
      expect(again.imported).toBe(0);
      expect(again.duplicates).toBe(1);
    } finally {
      service.close();
    }
  });

  it('imports Pi session JSONL entries', () => {
    const home = tempDir();
    stubHome(home);
    const folder = join(home, '.pi', 'agent', 'sessions', '--work--');
    writeFile(join(folder, '2027-01-08T09-00-00_abc.jsonl'), [
      JSON.stringify({ type: 'session', id: 'pi-session-1' }),
      JSON.stringify({ type: 'message', id: 'e1', timestamp: '2027-01-08T09:00:00+02:00', message: { role: 'user', content: 'Draft OPS-17 export check.' } }),
      JSON.stringify({ type: 'message', id: 'e2', timestamp: '2027-01-08T09:05:00+02:00', message: { role: 'assistant', content: [{ type: 'text', text: 'Checked the export.' }] } }),
    ].join('\n') + '\n');
    const service = makeService();
    createWorkProfile(service, home);
    try {
      const result = service.importProvider('work', 'pi', { consent: true });
      expect(result.imported).toBe(1);
      const evidence = service.repo.listEvidence('work')[0]!;
      expect(evidence.nativeId).toBe('pi-session-1');
      expect(evidence.issue).toBe('OPS-17');
      expect(evidence.metadata.parts).toHaveLength(2);
      const again = service.importProvider('work', 'pi', { consent: true });
      expect(again.imported).toBe(0);
      expect(again.duplicates).toBe(1);
    } finally {
      service.close();
    }
  });
});

describe('pinned review exclusions', () => {
  it('excludes projects, clients, threads and evidence from selection and reports, and persists them', () => {
    const home = tempDir();
    stubHome(home);
    const dbPath = join(tempDir(), 'exclusions.sqlite');
    const folder = join(home, '.claude', 'projects');
    writeFile(join(folder, 'app.jsonl'), claudeSession('claude-app', 'APP-42', 'Draft the portal validation rules'));
    writeFile(join(folder, 'ops.jsonl'), claudeSession('claude-ops', 'OPS-17', 'Investigate the invoice export'));
    const service = makeService('2027-01-11T07:55:00.000Z', dbPath);
    createWorkProfile(service, home);
    try {
      service.import('work', 'claude-code', folder, { consent: true });
      const activities = service.repo.listActivities('work');
      const app = activities.find((activity) => activity.issue === 'APP-42')!;
      const ops = activities.find((activity) => activity.issue === 'OPS-17')!;
      service.updateActivity('work', app.id, { project: 'Customer Portal', client: 'Northwind' });
      service.updateActivity('work', ops.id, { project: 'Internal Operations', client: 'Internal' });
      const before = service.state('work', { date: WORK_DATE });
      expect(before.summary.includedActivities).toBe(2);
      const originalSelectionId = before.selection.id;
      const appEvidence = service.repo.requireActivity(app.id).evidence[0]!;
      const opsEvidence = service.repo.requireActivity(ops.id).evidence[0]!;

      const projectExclusion = service.addReviewExclusion('work', { kind: 'project', value: 'Customer Portal' });
      const afterProject = service.state('work', { date: WORK_DATE });
      expect(afterProject.summary.includedActivities).toBe(1);
      expect(afterProject.excludedEvidenceIds).toContain(appEvidence.id);
      expect(afterProject.selection.evidenceIds).not.toContain(appEvidence.id);
      const reportAfterProject = service.report('work', { selectionId: originalSelectionId, audience: 'daily', locale: 'en', format: 'markdown' });
      expect(reportAfterProject.content).not.toContain('portal validation rules');
      expect(reportAfterProject.content).toContain('invoice export');

      const explicit = service.createSelection('work', { evidenceIds: [appEvidence.id, opsEvidence.id] });
      const explicitState = service.state('work', { selectionId: explicit.selectionId });
      expect(explicitState.selection.evidenceIds).toEqual([opsEvidence.id]);

      const clientExclusion = service.addReviewExclusion('work', { kind: 'client', value: 'Internal' });
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(0);
      service.removeReviewExclusion('work', clientExclusion.id);
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(1);

      const threadExclusion = service.addReviewExclusion('work', { kind: 'thread', value: opsEvidence.nativeId });
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(0);
      service.removeReviewExclusion('work', projectExclusion.id);
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(1);
      expect(service.state('work', { date: WORK_DATE }).excludedEvidenceIds).toContain(opsEvidence.id);
      service.removeReviewExclusion('work', threadExclusion.id);

      const evidenceExclusion = service.addReviewExclusion('work', { kind: 'evidence', value: appEvidence.id });
      expect(service.state('work', { date: WORK_DATE }).summary.includedActivities).toBe(1);
      expect(service.state('work', { date: WORK_DATE }).excludedEvidenceIds).toContain(appEvidence.id);
      expect(() => service.addReviewExclusion('work', { kind: 'unknown' as never, value: 'x' })).toThrow(/Invalid exclusion kind/i);
      expect(() => service.addReviewExclusion('work', { kind: 'project', value: '   ' })).toThrow(/required/i);
      expect(evidenceExclusion.kind).toBe('evidence');
    } finally {
      service.close();
    }

    const reopened = makeService('2027-01-11T07:55:00.000Z', dbPath);
    try {
      const exclusions = reopened.reviewExclusions('work');
      expect(exclusions).toHaveLength(1);
      expect(exclusions[0]).toMatchObject({ kind: 'evidence' });
      const state = reopened.state('work', { date: WORK_DATE });
      expect(state.summary.includedActivities).toBe(1);
      expect(state.excludedEvidenceIds.length).toBeGreaterThan(0);
    } finally {
      reopened.close();
    }
  });

  it('never selects hidden personal sources by default or through an explicit selection', () => {
    const root = tempDir();
    writeFile(join(root, 'claude', 'work.jsonl'), claudeSession('work-1', 'APP-42', 'Draft the portal rules'));
    writeFile(join(root, 'private', 'personal.jsonl'), claudeSession('personal-1', 'PRIV-1', 'Private holiday planning'));
    const service = makeService();
    createWorkProfile(service, root);
    try {
      service.import('work', 'claude-code', join(root, 'claude'), { consent: true });
      service.import('work', 'claude-code', join(root, 'private'), { consent: true, hidden: true });
      const state = service.state('work', { date: WORK_DATE });
      const privateEvidence = state.threads.find((evidence) => evidence.nativeId === 'personal-1')!;
      expect(state.excludedEvidenceIds).toContain(privateEvidence.id);
      expect(state.selection.evidenceIds).not.toContain(privateEvidence.id);
      expect(state.summary.includedActivities).toBe(1);
      const explicit = service.createSelection('work', { evidenceIds: [privateEvidence.id] });
      expect(service.state('work', { selectionId: explicit.selectionId }).selection.evidenceIds).toEqual([]);
    } finally {
      service.close();
    }
  });
});

describe('provider and exclusion API endpoints', () => {
  it('exposes provider catalog, preferences, consented import and exclusion routes', async () => {
    const home = tempDir();
    stubHome(home);
    writeFile(join(home, '.claude', 'projects', 'api.jsonl'), claudeSession('api-claude', 'APP-42', 'Draft API validation rules'));
    const service = makeService();
    createWorkProfile(service, home);
    const webRoot = tempDir('daydiff-web-');
    writeFile(join(webRoot, 'index.html'), '<!doctype html><title>Daydiff test</title>');
    const running = await startServer({ service, profileId: 'work', port: 0, token: 'test-session-token', webRoot });
    const headers = { 'X-Daydiff-Token': 'test-session-token', 'Content-Type': 'application/json' };
    const base = `http://127.0.0.1:${running.port}`;
    try {
      const catalogResponse = await fetch(`${base}/api/providers?profileId=work`, { headers });
      expect(catalogResponse.status).toBe(200);
      const catalog = await catalogResponse.json() as { providers: Array<{ id: string; available: boolean; enabled: boolean }> };
      const claude = catalog.providers.find((provider) => provider.id === 'claude-code');
      expect(claude).toMatchObject({ available: true, enabled: false });

      const anonymous = await fetch(`${base}/api/providers`, { headers });
      expect(anonymous.status).toBe(200);
      const anonymousBody = await anonymous.json() as { profileId: string | null; providers: unknown[] };
      expect(anonymousBody.profileId).toBeNull();
      expect(anonymousBody.providers.length).toBeGreaterThanOrEqual(10);

      const enable = await fetch(`${base}/api/providers/preferences`, {
        method: 'POST', headers, body: JSON.stringify({ profileId: 'work', providerId: 'claude-code', enabled: true }),
      });
      expect(enable.status).toBe(200);
      const enabledBody = await enable.json() as { provider: { enabled: boolean } };
      expect(enabledBody.provider.enabled).toBe(true);

      const preview = await fetch(`${base}/api/providers/preview`, {
        method: 'POST', headers, body: JSON.stringify({ profileId: 'work', providerId: 'claude-code' }),
      });
      expect(preview.status).toBe(200);
      expect(await preview.json()).toMatchObject({ providerId: 'claude-code', detectionOnly: false, available: true });

      const denied = await fetch(`${base}/api/providers/import`, {
        method: 'POST', headers, body: JSON.stringify({ profileId: 'work', providerId: 'claude-code', consent: false }),
      });
      expect(denied.status).toBe(403);

      const imported = await fetch(`${base}/api/providers/import`, {
        method: 'POST', headers, body: JSON.stringify({ profileId: 'work', providerId: 'claude-code', consent: true }),
      });
      expect(imported.status).toBe(200);
      expect(await imported.json()).toMatchObject({ providerId: 'claude-code', imported: 1, duplicates: 0 });

      const addExclusion = await fetch(`${base}/api/exclusions`, {
        method: 'POST', headers, body: JSON.stringify({ profileId: 'work', kind: 'project', value: 'Customer Portal' }),
      });
      expect(addExclusion.status).toBe(200);
      const added = await addExclusion.json() as { exclusion: { id: string; kind: string; value: string } };
      expect(added.exclusion).toMatchObject({ kind: 'project', value: 'Customer Portal' });

      const listExclusions = await fetch(`${base}/api/exclusions?profileId=work`, { headers });
      expect(listExclusions.status).toBe(200);
      const listed = await listExclusions.json() as { exclusions: Array<{ id: string }> };
      expect(listed.exclusions).toHaveLength(1);

      const remove = await fetch(`${base}/api/exclusions/${encodeURIComponent(added.exclusion.id)}?profileId=work`, { method: 'DELETE', headers });
      expect(remove.status).toBe(200);
      expect((await (await fetch(`${base}/api/exclusions?profileId=work`, { headers })).json() as { exclusions: unknown[] }).exclusions).toHaveLength(0);
    } finally {
      await running.close();
      service.close();
    }
  });
});
