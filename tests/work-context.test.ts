import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DaydiffService } from '../src/app/service.js';
import { startServer } from '../src/web/server.js';
import { cleanupTemp, createWorkProfile, makeService, tempDir, writeFile, WORK_DATE } from './helpers.js';

afterEach(cleanupTemp);

function migrationsDir(): string {
  return resolve(process.cwd(), 'migrations');
}

describe('work context model and migration compatibility', () => {
  it('upgrades an existing 005 database without losing profiles or activities and applies safe defaults', () => {
    const dir = tempDir();
    const dbPath = join(dir, 'legacy.sqlite');
    const legacy = new Database(dbPath);
    legacy.pragma('foreign_keys = ON');
    legacy.exec('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const files = readdirSync(migrationsDir()).filter((file) => /^\d+_.*\.sql$/.test(file)).sort()
      .filter((file) => Number(file.slice(0, file.indexOf('_'))) <= 5);
    for (const file of files) {
      legacy.exec(readFileSync(join(migrationsDir(), file), 'utf8'));
      legacy.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)').run(Number(file.slice(0, file.indexOf('_'))), '2027-01-01T00:00:00.000Z');
    }
    legacy.prepare(`INSERT INTO profiles(
      id,name,kind,locale,timezone,working_days,holidays,authorized_roots,exclusions,client_boundary,checkpoint,join_minutes,no_diacritics,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'legacy-work', 'Legacy Work', 'work', 'en', 'Europe/Bucharest', '[1,2,3,4,5]', '[]', '[]', '[]', 'Acme', null, 10, 0, '2026-12-01T00:00:00.000Z',
    );
    legacy.prepare(`INSERT INTO profiles(
      id,name,kind,locale,timezone,working_days,holidays,authorized_roots,exclusions,client_boundary,checkpoint,join_minutes,no_diacritics,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'legacy-client', 'Legacy Client', 'client', 'ro', 'Europe/Bucharest', '[1,2,3,4,5]', '[]', '[]', '[]', null, null, 10, 0, '2026-12-01T00:00:00.000Z',
    );
    legacy.prepare(`INSERT INTO profiles(
      id,name,kind,locale,timezone,working_days,holidays,authorized_roots,exclusions,client_boundary,checkpoint,join_minutes,no_diacritics,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'legacy-personal', 'Legacy Personal', 'personal', 'en', 'Europe/Bucharest', '[1,2,3,4,5]', '[]', '[]', '[]', null, null, 10, 0, '2026-12-01T00:00:00.000Z',
    );
    legacy.prepare(`INSERT INTO activities(id,profile_id,title,original_title,status,original_status,project,client,issue,confidence_reason,private,excluded,revision,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'act_legacy', 'legacy-work', 'Legacy activity', 'Legacy activity', 'drafted', 'drafted', 'Portal', 'Acme', null, 'legacy', 0, 0, 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z',
    );
    legacy.close();

    const service = new DaydiffService({ dbPath, clock: () => '2027-01-11T07:55:00.000Z' });
    try {
      expect(service.repo.requireProfile('legacy-work')).toMatchObject({
        workMode: 'company_employee', activeClientId: null, activeProjectId: null, clientBoundary: 'Acme',
      });
      expect(service.repo.requireProfile('legacy-client').workMode).toBe('outsourcing');
      expect(service.repo.requireProfile('legacy-personal').workMode).toBe('personal');
      expect(service.repo.listClients('legacy-work')).toEqual([]);
      expect(service.repo.listProjects('legacy-work')).toEqual([]);
      const activity = service.repo.requireActivity('act_legacy');
      expect(activity).toMatchObject({ title: 'Legacy activity', project: 'Portal', client: 'Acme', clientId: null, projectId: null, role: null });
      expect(activity.profileId).toBe('legacy-work');

      // New work context can be added to upgraded profiles and remains profile-scoped.
      const client = service.createClient('legacy-work', { name: 'Acme', color: '#6e8fff' });
      const project = service.createProject('legacy-work', { name: 'Portal', clientId: client.id, role: 'frontend' });
      expect(service.repo.updateProfile('legacy-work', { activeClientId: client.id, activeProjectId: project.id }).activeProjectId).toBe(project.id);
      expect(service.state('legacy-work', { date: WORK_DATE }).filters).toEqual({ clientId: client.id, projectId: project.id });
    } finally { service.close(); }
  });

  it('isolates clients and projects by profile and keeps activity assignments coherent', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    service.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [root], locale: 'en' });

    const acme = service.createClient('work', { name: 'Acme', code: 'ACM', color: '#6e8fff' });
    const beta = service.createClient('work', { name: 'Beta', code: 'BET' });
    const personalClient = service.createClient('personal', { name: 'Home', color: '#49b6a5' });
    expect(service.listClients('work').map((client) => client.name)).toEqual(['Acme', 'Beta']);
    expect(service.listClients('personal').map((client) => client.name)).toEqual(['Home']);
    expect(() => service.repo.requireClientForProfile(personalClient.id, 'work')).toThrow(/Cross-profile/i);
    expect(() => service.updateClient('work', personalClient.id, { name: 'Leak' })).toThrow(/Cross-profile/i);
    expect(() => service.deleteClient('work', personalClient.id)).toThrow(/Cross-profile/i);
    expect(() => service.createProject('work', { name: 'Leak project', clientId: personalClient.id })).toThrow(/Cross-profile/i);
    expect(() => service.createProject('personal', { name: 'Leak project', clientId: acme.id })).toThrow(/Cross-profile/i);

    const portal = service.createProject('work', { name: 'Customer Portal', clientId: acme.id, role: 'fullstack', color: '#6e8fff' });
    const backend = service.createProject('work', { name: 'Billing API', clientId: acme.id, role: 'backend' });
    const betaProject = service.createProject('work', { name: 'Beta App', clientId: beta.id, role: 'frontend' });
    expect(service.listProjects('work', acme.id).map((project) => project.name)).toEqual(['Billing API', 'Customer Portal']);
    expect(() => service.listProjects('work', personalClient.id)).toThrow(/Cross-profile/i);

    const activity = service.addManualActivity('work', {
      title: 'Built portal checkout', clientId: acme.id, projectId: portal.id, role: 'fullstack',
      workDate: WORK_DATE, confirmedSeconds: 1800,
    });
    expect(activity).toMatchObject({ clientId: acme.id, projectId: portal.id, client: 'Acme', project: 'Customer Portal', role: 'fullstack' });
    expect(() => service.addManualActivity('work', { title: 'Bad', clientId: personalClient.id })).toThrow(/Cross-profile/i);
    expect(() => service.updateActivity('work', activity.id, { clientId: acme.id, projectId: betaProject.id })).toThrow(/Project does not belong to client/i);
    const autoSwitched = service.updateActivity('work', activity.id, { projectId: betaProject.id });
    expect(autoSwitched).toMatchObject({ clientId: beta.id, client: 'Beta', projectId: betaProject.id, project: 'Beta App' });
    const backToAcme = service.updateActivity('work', activity.id, { clientId: acme.id, projectId: portal.id });
    expect(backToAcme).toMatchObject({ clientId: acme.id, client: 'Acme', projectId: portal.id, project: 'Customer Portal' });

    const renamed = service.updateClient('work', acme.id, { name: 'Acme Corp' });
    expect(renamed.name).toBe('Acme Corp');
    expect(service.repo.requireActivity(activity.id)).toMatchObject({ clientId: acme.id, client: 'Acme Corp' });
    const updatedProject = service.updateProject('work', portal.id, { name: 'Acme Portal', role: 'backend' });
    expect(updatedProject).toMatchObject({ name: 'Acme Portal', role: 'backend' });
    expect(service.repo.requireActivity(activity.id).project).toBe('Acme Portal');

    expect(() => service.repo.updateProfile('work', { activeClientId: personalClient.id })).toThrow(/Cross-profile/i);
    expect(() => service.repo.updateProfile('work', { activeProjectId: betaProject.id, activeClientId: acme.id })).toThrow(/does not belong/i);
    service.repo.updateProfile('work', { activeClientId: acme.id, activeProjectId: portal.id });
    service.deleteProject('work', portal.id);
    const afterProjectDelete = service.repo.requireActivity(activity.id);
    expect(afterProjectDelete.projectId).toBeNull();
    expect(afterProjectDelete.project).toBe('Acme Portal');
    expect(service.repo.requireProfile('work').activeProjectId).toBeNull();

    service.repo.updateProfile('work', { activeClientId: acme.id });
    service.deleteClient('work', acme.id);
    const afterClientDelete = service.repo.requireActivity(activity.id);
    expect(afterClientDelete.clientId).toBeNull();
    expect(afterClientDelete.client).toBe('Acme Corp');
    expect(service.repo.requireProfile('work').activeClientId).toBeNull();
    expect(service.listProjects('work').some((project) => project.id === backend.id && project.clientId === null)).toBe(true);
  });
});

describe('client filtering in state, list and reports', () => {
  it('filters work by client/project and never leaks another client into client-facing reports', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root, { clientBoundary: 'Beta' });
    const acme = service.createClient('work', { name: 'Acme' });
    const beta = service.createClient('work', { name: 'Beta' });
    const gamma = service.createClient('work', { name: 'Gamma' });
    const acmeProject = service.createProject('work', { name: 'Portal', clientId: acme.id, role: 'fullstack' });
    const betaProject = service.createProject('work', { name: 'Billing', clientId: beta.id, role: 'backend' });
    const gammaProject = service.createProject('work', { name: 'Notes', clientId: gamma.id, role: 'design' });

    const acmeActivity = service.addManualActivity('work', {
      title: 'Acme portal validation', clientId: acme.id, projectId: acmeProject.id, workDate: WORK_DATE, confirmedSeconds: 1800,
    });
    const betaActivity = service.addManualActivity('work', {
      title: 'Beta billing export', clientId: beta.id, projectId: betaProject.id, workDate: WORK_DATE, confirmedSeconds: 1200,
    });
    const gammaActivity = service.addManualActivity('work', {
      title: 'Gamma design notes', clientId: gamma.id, projectId: gammaProject.id, workDate: WORK_DATE, confirmedSeconds: 600,
    });

    const all = service.state('work', { date: WORK_DATE });
    expect(all.activities).toHaveLength(3);
    expect(all.summary.confirmedSeconds).toBe(3600);
    expect(all.clients.map((client) => client.name)).toEqual(['Acme', 'Beta', 'Gamma']);
    expect(all.projects).toHaveLength(3);

    const acmeState = service.state('work', { date: WORK_DATE, clientId: acme.id });
    expect(acmeState.filters).toEqual({ clientId: acme.id, projectId: null });
    expect(acmeState.activities.map((activity) => activity.id)).toEqual([acmeActivity.id]);
    expect(acmeState.threads.map((thread) => thread.title)).toEqual(['Acme portal validation']);
    expect(acmeState.selection.evidenceIds).toEqual(acmeActivity.evidence.map((evidence) => evidence.id));
    expect(acmeState.summary.confirmedSeconds).toBe(1800);
    expect(acmeState.summary.includedActivities).toBe(1);

    const projectState = service.state('work', { date: WORK_DATE, clientId: acme.id, projectId: acmeProject.id });
    expect(projectState.activities.map((activity) => activity.id)).toEqual([acmeActivity.id]);
    expect(projectState.summary.confirmedSeconds).toBe(1800);

    const list = service.list('work', { date: WORK_DATE, clientId: beta.id });
    expect(list.items.map((item) => item.id)).toEqual([betaActivity.id]);
    expect(() => service.state('work', { date: WORK_DATE, clientId: 'client_missing' })).toThrow(/Client not found/i);

    // Persisted active client/project settings drive default state/list filtering.
    service.repo.updateProfile('work', { activeClientId: gamma.id, activeProjectId: gammaProject.id });
    expect(service.state('work', { date: WORK_DATE }).activities.map((activity) => activity.id)).toEqual([gammaActivity.id]);
    expect(service.list('work', { date: WORK_DATE }).items.map((item) => item.id)).toEqual([gammaActivity.id]);
    expect(service.state('work', { date: WORK_DATE, clientId: null }).activities).toHaveLength(3);
    service.repo.updateProfile('work', { activeClientId: null, activeProjectId: null });

    // A selection containing all clients still filters reports by explicit client filter.
    const allSelection = service.state('work', { date: WORK_DATE }).selection.id;
    const acmeDaily = service.report('work', { selectionId: allSelection, audience: 'daily', locale: 'en', format: 'markdown', clientId: acme.id });
    expect(acmeDaily.content).toContain('Acme portal validation');
    expect(acmeDaily.content).not.toContain('Beta billing export');
    expect(acmeDaily.content).not.toContain('Gamma design notes');

    const acmeFinance = service.report('work', { selectionId: allSelection, audience: 'allocation', locale: 'en', format: 'csv', clientId: acme.id });
    expect(acmeFinance.content).toContain('Portal');
    expect(acmeFinance.content).not.toContain('Billing');
    expect(acmeFinance.content).not.toContain('Notes');

    // Client-facing boundary uses the configured boundary (Beta) and never includes Acme/Gamma.
    const clientBoundaryReport = service.report('work', { selectionId: allSelection, audience: 'client', locale: 'en', format: 'markdown' });
    expect(clientBoundaryReport.content).toContain('Beta billing export');
    expect(clientBoundaryReport.content).not.toContain('Acme portal validation');
    expect(clientBoundaryReport.content).not.toContain('Gamma design notes');
    const clientBoundaryJson = service.report('work', { selectionId: allSelection, audience: 'client', locale: 'en', format: 'json' });
    expect(clientBoundaryJson.content).toContain('Beta billing export');
    expect(clientBoundaryJson.content).not.toContain('Acme portal validation');

    // Explicit clientId for a client update targets that client and still excludes all others.
    const acmeClientReport = service.report('work', { selectionId: allSelection, audience: 'client', locale: 'en', format: 'markdown', clientId: acme.id });
    expect(acmeClientReport.content).toContain('Acme portal validation');
    expect(acmeClientReport.content).not.toContain('Beta billing export');
    expect(acmeClientReport.content).not.toContain('Gamma design notes');
    expect(acmeClientReport.content).toContain('Acme');
  });
});

describe('CSV and manual activity client/project assignment', () => {
  it('accepts optional client in CSV, preserves user corrections on re-import, and isolates imports by profile', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    service.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [root], locale: 'en' });
    const csv = writeFile(join(root, 'activity.csv'), [
      'external_id,date,title,project,issue,minutes,notes,client',
      'a1,2027-01-08,Drafted portal rules,Portal,,30,Initial note,Acme',
      'a2,2027-01-08,Legacy row,Ops,,,No client column value,',
    ].join('\n'));
    const result = service.import('work', 'activity-csv', csv, { consent: true });
    expect(result.imported).toBe(2);
    expect(result.quarantined).toBe(0);
    const acme = service.listClients('work').find((client) => client.name === 'Acme');
    expect(acme).toBeDefined();
    const portal = service.listProjects('work').find((project) => project.name === 'Portal');
    expect(portal).toMatchObject({ clientId: acme?.id });
    const imported = service.repo.listActivities('work').find((activity) => activity.title === 'Drafted portal rules');
    expect(imported).toMatchObject({ client: 'Acme', project: 'Portal', clientId: acme?.id, projectId: portal?.id });

    const beta = service.createClient('work', { name: 'Beta' });
    const betaProject = service.createProject('work', { name: 'Beta Project', clientId: beta.id, role: 'frontend' });
    service.updateActivity('work', imported!.id, { clientId: beta.id, projectId: betaProject.id, role: 'frontend' });
    writeFile(csv, [
      'external_id,date,title,project,issue,minutes,notes,client',
      'a1,2027-01-08,Drafted portal rules,Portal,,30,Updated source note,Acme',
      'a2,2027-01-08,Legacy row,Ops,,,No client column value,',
    ].join('\n'));
    const reimport = service.import('work', 'activity-csv', csv, { consent: true });
    expect(reimport.imported).toBe(1);
    expect(reimport.duplicates).toBe(1);
    const preserved = service.repo.requireActivity(imported!.id);
    expect(preserved).toMatchObject({ clientId: beta.id, projectId: betaProject.id, client: 'Beta', project: 'Beta Project', role: 'frontend' });
    expect(preserved.evidence[0]?.client).toBe('Acme');

    const manual = service.addManualActivity('work', {
      title: 'Manual client work', clientId: acme!.id, projectId: portal!.id, role: 'fullstack',
      workDate: WORK_DATE, confirmedSeconds: 900,
    });
    expect(manual).toMatchObject({ client: 'Acme', project: 'Portal', clientId: acme!.id, projectId: portal!.id, role: 'fullstack' });
    expect(manual.evidence[0]?.client).toBe('Acme');

    // Importing a CSV with the same client name in another profile creates a separate profile-owned client.
    const personalCsv = writeFile(join(root, 'personal.csv'), [
      'external_id,date,title,project,issue,minutes,notes,client',
      'p1,2027-01-08,Personal admin,Home,,,note,Acme',
    ].join('\n'));
    service.import('personal', 'activity-csv', personalCsv, { consent: true });
    const personalAcme = service.listClients('personal').find((client) => client.name === 'Acme');
    expect(personalAcme?.id).not.toBe(acme?.id);
    expect(service.listClients('work').find((client) => client.name === 'Acme')?.id).toBe(acme?.id);
  });
});

describe('work context HTTP API', () => {
  it('supports client/project CRUD, profile filters, activity assignment and filtered reports', async () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    service.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [root], locale: 'en' });
    const webRoot = tempDir('daydiff-work-web-');
    writeFile(join(webRoot, 'index.html'), '<!doctype html><title>Daydiff test</title>');
    const running = await startServer({ service, profileId: 'work', port: 0, token: 'work-token', webRoot });
    const headers = { 'X-Daydiff-Token': 'work-token', 'Content-Type': 'application/json' };
    const call = async <T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> => {
      const response = await fetch(`http://127.0.0.1:${running.port}${path}`, {
        method: init.method ?? 'GET', headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
      return { status: response.status, body: await response.json() as T };
    };
    try {
      const client = await call<{ id: string; name: string }>('/api/clients', { method: 'POST', body: { profileId: 'work', name: 'Acme', color: '#6e8fff' } });
      expect(client.status).toBe(200);
      expect(client.body.name).toBe('Acme');
      const project = await call<{ id: string; clientId: string; role: string }>('/api/projects', {
        method: 'POST', body: { profileId: 'work', name: 'Portal', clientId: client.body.id, role: 'fullstack' },
      });
      expect(project.status).toBe(200);
      expect(project.body).toMatchObject({ clientId: client.body.id, role: 'fullstack' });
      const work = await call<{ clients: unknown[]; projects: unknown[]; workMode: string }>('/api/work?profileId=work');
      expect(work.body.workMode).toBe('company_employee');
      expect(work.body.clients).toHaveLength(1);
      expect(work.body.projects).toHaveLength(1);

      const cross = await call<{ error: string }>('/api/projects', {
        method: 'POST', body: { profileId: 'personal', name: 'Bad', clientId: client.body.id },
      });
      expect(cross.status).toBe(403);
      expect(cross.body.error).toMatch(/Cross-profile/i);

      const activity = await call<{ id: string; clientId: string; projectId: string; role: string }>('/api/activity', {
        method: 'POST', body: {
          profileId: 'work', title: 'Portal API work', clientId: client.body.id, projectId: project.body.id,
          role: 'fullstack', status: 'drafted', workDate: WORK_DATE, confirmedSeconds: 1800,
        },
      });
      expect(activity.status).toBe(200);
      expect(activity.body).toMatchObject({ clientId: client.body.id, projectId: project.body.id, role: 'fullstack' });

      const patchedProfile = await call<{ activeClientId: string; activeProjectId: string; workMode: string }>('/api/profile/work', {
        method: 'PATCH', body: { activeClientId: client.body.id, activeProjectId: project.body.id, workMode: 'outsourcing' },
      });
      expect(patchedProfile.status).toBe(200);
      expect(patchedProfile.body).toMatchObject({ activeClientId: client.body.id, activeProjectId: project.body.id, workMode: 'outsourcing' });

      const state = await call<{ filters: { clientId: string; projectId: string }; activities: Array<{ id: string }>; selection: { id: string } }>(`/api/state?profileId=work&date=${WORK_DATE}`);
      expect(state.body.filters).toEqual({ clientId: client.body.id, projectId: project.body.id });
      expect(state.body.activities.map((item) => item.id)).toEqual([activity.body.id]);

      const allState = await call<{ activities: Array<{ id: string }> }>(`/api/state?profileId=work&date=${WORK_DATE}&clientId=all&projectId=all`);
      expect(allState.body.activities).toHaveLength(1);

      const report = await call<{ content: string }>('/api/report', {
        method: 'POST', body: {
          profileId: 'work', selectionId: state.body.selection.id, audience: 'client', locale: 'en', format: 'markdown',
          clientId: client.body.id,
        },
      });
      expect(report.status).toBe(200);
      expect(report.body.content).toContain('Portal API work');

      const updated = await call<{ role: string }>(`/api/projects/${project.body.id}`, { method: 'PATCH', body: { profileId: 'work', role: 'backend' } });
      expect(updated.body.role).toBe('backend');
      const deleted = await call<{ ok: boolean }>(`/api/projects/${project.body.id}?profileId=work`, { method: 'DELETE' });
      expect(deleted.body.ok).toBe(true);
    } finally {
      await running.close();
      service.close();
    }
  });
});
