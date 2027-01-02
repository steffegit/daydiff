import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Activity, Profile } from '../contracts.js';
import { DaydiffService } from '../app/service.js';

export const DEMO_NOW = '2027-01-11T07:55:00.000Z';
export const DEMO_WORK_DATE = '2027-01-08';
export const DEMO_PROFILE_ID = 'work';

export interface DemoResult {
  profileId: string;
  created: boolean;
  dbPath: string;
  confirmedMinutes: number;
  estimatedCost: string | null;
  currency: string | null;
  jiraDrafts: number;
  jiraMinutes: number;
  unmatchedMinutes: number;
  allocationRows: number;
}

function findByIssue(activities: Activity[], issue: string): Activity | undefined {
  return activities.find((activity) => activity.issue === issue && !activity.excluded && !activity.private);
}

function localIso(date: string, time: string, offset = '+02:00'): string {
  return new Date(`${date}T${time}${offset}`).toISOString();
}

export function seedDemo(service: DaydiffService, fixturesRoot: string, options: { dbPath: string }): DemoResult {
  const root = realpathSync(resolve(fixturesRoot));
  const existing = service.repo.getProfile(DEMO_PROFILE_ID);
  let created = false;
  if (!existing) {
    created = true;
    service.initProfile({
      id: DEMO_PROFILE_ID, name: 'Work — synthetic demo', kind: 'work', locale: 'en', timezone: 'Europe/Bucharest',
      workingDays: [1, 2, 3, 4, 5], holidays: ['2027-01-01'],
      authorizedRoots: [root], exclusions: ['personal', 'holiday', 'holiday train'],
      clientBoundary: 'Northwind', noDiacritics: false,
    });
    service.import(DEMO_PROFILE_ID, 'claude-code', join(root, 'claude'), { consent: true });
    service.import(DEMO_PROFILE_ID, 'codex', join(root, 'codex'), { consent: true });
    service.import(DEMO_PROFILE_ID, 'text', join(root, 'notes', 'invoice-export-note.md'), { consent: true });
    service.import(DEMO_PROFILE_ID, 'calendar-csv', join(root, 'calendar.csv'), { consent: true });
    service.import(DEMO_PROFILE_ID, 'claude-code', join(root, 'private'), { consent: true, hidden: true });
    service.importIssues(DEMO_PROFILE_ID, join(root, 'issues.csv'));
    const policy = JSON.parse(awaitJson(join(root, 'policy-DEMO-1.json'))) as unknown;
    service.importPolicy(DEMO_PROFILE_ID, policy);
    // The demo shows finance allocation, so it turns the optional feature on.
    service.repo.updateGlobalSettings({ preferences: { financeEnabled: true } });

    const activities = service.repo.listActivities(DEMO_PROFILE_ID);
    const portal = findByIssue(activities, 'APP-42');
    const support = findByIssue(activities, 'OPS-17');
    const workshop = activities.find((activity) => activity.project === 'Customer Portal' && !activity.issue);
    const profile = service.repo.requireProfile(DEMO_PROFILE_ID);
    const stamp = service.repo.clock();

    if (portal) {
      service.repo.db.transaction(() => {
        service.repo.db.prepare('UPDATE activities SET title=?,title_ro=?,status=?,original_status=?,project=?,client=?,issue=?,context=?,context_ro=?,confidence_reason=? WHERE id=?').run(
          'Drafted the customer portal validation rules', 'Am pregătit regulile de validare pentru portalul clientului',
          'drafted', 'drafted', 'Customer Portal', 'Northwind', 'APP-42',
          'The validation draft is ready for the pilot review.', 'Ciorna de validare este pregătită pentru revizuirea pilotului.',
          'Exact issue key APP-42 matched two local agent threads within profile and project', portal.id,
        );
        service.repo.db.prepare('DELETE FROM time_entries WHERE activity_id=?').run(portal.id);
        service.repo.addTimeEntry({
          activityId: portal.id, workDate: DEMO_WORK_DATE, startAt: localIso(DEMO_WORK_DATE, '09:00:00'),
          endAt: localIso(DEMO_WORK_DATE, '10:30:00'), proposedSeconds: 5400, confirmedSeconds: 5400,
          origin: 'user', billability: 'UNDECIDED', stableKey: `${portal.id}:confirmed-demo`,
        });
        service.repo.audit(DEMO_PROFILE_ID, 'time_entry', portal.id, 'confirmed_seconds', null, 5400, 'Synthetic fixture: manually confirmed 90 minutes');
      })();
    }
    if (support) {
      service.repo.db.transaction(() => {
        service.repo.db.prepare('UPDATE activities SET title=?,title_ro=?,status=?,original_status=?,project=?,client=?,issue=?,context=?,context_ro=?,confidence_reason=? WHERE id=?').run(
          'Investigated the failed invoice export', 'Am investigat eroarea la exportul facturilor',
          'investigated', 'investigated', 'Internal Operations', 'Internal', 'OPS-17',
          'The export fix still needs verification.', 'Mai trebuie să verific remedierea exportului.',
          'Explicit issue key OPS-17 parsed from pasted operations note', support.id,
        );
        service.repo.db.prepare('DELETE FROM time_entries WHERE activity_id=?').run(support.id);
        service.repo.addTimeEntry({
          activityId: support.id, workDate: DEMO_WORK_DATE, startAt: localIso(DEMO_WORK_DATE, '11:00:00'),
          endAt: localIso(DEMO_WORK_DATE, '11:45:00'), proposedSeconds: 2700, confirmedSeconds: 2700,
          origin: 'user', billability: 'UNDECIDED', stableKey: `${support.id}:confirmed-demo`,
        });
        service.repo.audit(DEMO_PROFILE_ID, 'time_entry', support.id, 'confirmed_seconds', null, 2700, 'Synthetic fixture: manually confirmed 45 minutes');
      })();
    }
    if (workshop) {
      service.repo.db.transaction(() => {
        service.repo.db.prepare('UPDATE activities SET title=?,title_ro=?,status=?,original_status=?,project=?,client=?,issue=NULL,blocker=?,blocker_ro=?,context=NULL,confidence_reason=? WHERE id=?').run(
          'Agreed the fields for the pilot at the confirmed workshop', 'Am stabilit câmpurile pentru pilot la atelierul confirmat',
          'discussed', 'discussed', 'Customer Portal', 'Northwind', 'Waiting for sample data.', 'Aștept datele de test.',
          'No issue key; confirmed calendar attendance and attendee note remain unmatched for review', workshop.id,
        );
        service.repo.db.prepare('DELETE FROM time_entries WHERE activity_id=?').run(workshop.id);
        service.repo.addTimeEntry({
          activityId: workshop.id, workDate: DEMO_WORK_DATE, startAt: localIso(DEMO_WORK_DATE, '14:00:00'),
          endAt: localIso(DEMO_WORK_DATE, '14:30:00'), proposedSeconds: 1800, confirmedSeconds: 1800,
          origin: 'user', billability: 'UNDECIDED', stableKey: `${workshop.id}:confirmed-demo`,
        });
        service.repo.audit(DEMO_PROFILE_ID, 'time_entry', workshop.id, 'confirmed_seconds', null, 1800, 'Synthetic fixture: manually confirmed 30 minutes');
      })();
    }
    for (const activity of activities.filter((item) => item.excluded || item.private)) {
      service.repo.db.prepare('UPDATE activities SET excluded=1,private=1,confidence_reason=? WHERE id=?').run('Pinned exclusion: hidden personal source is never included by select all', activity.id);
    }
    const northwind = service.repo.ensureClientByName(DEMO_PROFILE_ID, 'Northwind');
    const internal = service.repo.ensureClientByName(DEMO_PROFILE_ID, 'Internal');
    const portalProject = service.repo.ensureProjectByName(DEMO_PROFILE_ID, 'Customer Portal', northwind?.id ?? null);
    const opsProject = service.repo.ensureProjectByName(DEMO_PROFILE_ID, 'Internal Operations', internal?.id ?? null);
    if (portalProject) service.repo.updateProject(DEMO_PROFILE_ID, portalProject.id, { role: 'fullstack', color: '#6e8fff' });
    if (opsProject) service.repo.updateProject(DEMO_PROFILE_ID, opsProject.id, { role: 'ops', color: '#d3a15f' });
    service.repo.db.prepare('UPDATE activities SET client_id=?,project_id=?,role=? WHERE profile_id=? AND project=? AND client=?')
      .run(northwind?.id ?? null, portalProject?.id ?? null, 'fullstack', DEMO_PROFILE_ID, 'Customer Portal', 'Northwind');
    service.repo.db.prepare('UPDATE activities SET client_id=?,project_id=?,role=? WHERE profile_id=? AND project=? AND client=?')
      .run(internal?.id ?? null, opsProject?.id ?? null, 'ops', DEMO_PROFILE_ID, 'Internal Operations', 'Internal');
    service.repo.updateProfile(DEMO_PROFILE_ID, { checkpoint: null });
    void profile; void stamp;
  }

  const state = service.state(DEMO_PROFILE_ID, { start: new Date(localIso(DEMO_WORK_DATE, '00:00:00')).toISOString(), end: new Date(localIso('2027-01-09', '00:00:00')).toISOString(), now: DEMO_NOW });
  const worklog = service.worklogDrafts(DEMO_PROFILE_ID, state.selection.id, 'en');
  const allocations = service.report(DEMO_PROFILE_ID, { selectionId: state.selection.id, audience: 'allocation', locale: 'en', format: 'json' });
  const allocationJson = JSON.parse(allocations.content) as { rows: Array<{ seconds: number; estimatedCost: string | null; currency: string | null }>; totals: Array<{ currency: string | null; estimatedCost: string | null; seconds: number }> };
  const jiraSeconds = worklog.drafts.reduce((sum, draft) => sum + draft.durationSeconds, 0);
  const unmatchedSeconds = state.activities.filter((activity) => !activity.excluded && !activity.private && !activity.issue)
    .flatMap((activity) => activity.timeEntries).reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  return {
    profileId: DEMO_PROFILE_ID, created, dbPath: options.dbPath,
    confirmedMinutes: Math.round(state.summary.confirmedSeconds / 60),
    estimatedCost: allocationJson.totals.find((total) => total.currency === 'RON')?.estimatedCost ?? null,
    currency: 'RON', jiraDrafts: worklog.drafts.length, jiraMinutes: Math.round(jiraSeconds / 60),
    unmatchedMinutes: Math.round(unmatchedSeconds / 60), allocationRows: allocationJson.rows.length,
  };
}

function awaitJson(path: string): string {
  if (!existsSync(path)) throw new Error(`Demo fixture is missing: ${path}`);
  return readFileSync(path, 'utf8');
}

export function demoFixturesRoot(cwd = process.cwd()): string {
  return resolve(cwd, 'fixtures', 'demo');
}
