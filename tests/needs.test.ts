import { afterEach, describe, expect, it } from 'vitest';
import { seedDemo, DEMO_NOW } from '../src/demo/seed.js';
import { JiraService } from '../src/integrations/jira-service.js';
import { cleanupTemp, fixturesRoot, makeService } from './helpers.js';

afterEach(() => { cleanupTemp(); });

function demo() {
  const service = makeService(DEMO_NOW);
  seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
  return service;
}

describe('what a day still needs from the user', () => {
  it('asks for an issue key on timed work without one', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    expect(state.needs.map((need) => need.kind)).toEqual(['issue']);
    const [need] = state.needs;
    expect(need).toMatchObject({ id: `issue:${need!.activityId}`, issue: null, basis: 'none' });
    expect(state.includedActivityIds).toHaveLength(3);
    service.close();
  });

  it('suggests a key from an overlapping calendar event and the proposed time for unconfirmed work', () => {
    const service = demo();
    const workshop = service.repo.listActivities('work').find((activity) => activity.title.startsWith('Agreed the fields'))!;
    const portal = service.repo.listActivities('work').find((activity) => activity.issue === 'APP-42')!;
    service.repo.db.prepare("UPDATE evidence SET title='APP-51 pilot workshop' WHERE evidence_type='calendar' AND profile_id='work'").run();
    service.repo.db.prepare('UPDATE time_entries SET confirmed_seconds=NULL WHERE activity_id=?').run(portal.id);
    const state = service.state('work', { date: '2027-01-08' });
    const time = state.needs.find((need) => need.kind === 'time');
    expect(time).toMatchObject({ activityId: portal.id, seconds: 5400, basis: 'proposed' });
    const issue = state.needs.find((need) => need.kind === 'issue');
    expect(issue).toMatchObject({ activityId: workshop.id, issue: 'APP-51' });
    expect(['evidence', 'calendar']).toContain(issue?.basis);
    service.close();
  });

  it('lists a calendar event that was left out of the day', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    const meeting = state.threads.find((evidence) => evidence.evidenceType === 'calendar')!;
    const selectionId = service.createSelection('work', {
      evidenceIds: state.selection.evidenceIds.filter((id) => id !== meeting.id), start: state.window.start, end: state.window.end,
    }).selectionId;
    const next = service.state('work', { selectionId });
    const gap = next.needs.find((need) => need.kind === 'gap');
    expect(gap).toMatchObject({ evidenceId: meeting.id, seconds: 1800, basis: 'calendar' });
    service.close();
  });
});

describe('confirm day', () => {
  it('confirms proposed time as proposed, keeps the start, and marks the day reviewed without approving Jira', () => {
    const service = demo();
    const portal = service.repo.listActivities('work').find((activity) => activity.issue === 'APP-42')!;
    service.repo.db.prepare('UPDATE time_entries SET confirmed_seconds=NULL WHERE activity_id=?').run(portal.id);
    const state = service.state('work', { date: '2027-01-08' });
    const before = state.activities.find((activity) => activity.id === portal.id)!.timeEntries[0]!;
    const result = service.confirmDay('work', state.selection.id);
    expect(result.confirmedEntries).toBe(1);
    const entry = service.repo.requireActivity(portal.id).timeEntries[0]!;
    expect(entry).toMatchObject({ confirmedSeconds: 5400, startAt: before.startAt });
    expect(service.daySummaries('work', '2027-01-08', '2027-01-08').days[0]?.reviewed).toBe(true);
    const jira = new JiraService({ repo: service.repo });
    expect(jira.listDeliveries('work', 'APPROVED')).toHaveLength(0);
    service.close();
  });

  it('does not call items that were already there late once the day is confirmed', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    service.confirmDay('work', state.selection.id);
    expect(service.state('work', { date: '2027-01-08' }).missedItems).toEqual([]);
    service.close();
  });

  it('keeps the day reviewed when its output is generated again', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    service.confirmDay('work', state.selection.id);
    service.report('work', { selectionId: state.selection.id, audience: 'daily', locale: 'en', format: 'json' });
    expect(service.daySummaries('work', '2027-01-08', '2027-01-08').days[0]?.reviewed).toBe(true);
    service.close();
  });
});

describe('Jira worklogs for one day', () => {
  it('returns the day drafts with what blocks each one', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    const jira = new JiraService({ repo: service.repo });
    const day = jira.dayWorklogs('work', state.selection.id, 'en');
    expect(day.deliveries.map((delivery) => delivery.issueKey).sort()).toEqual(['APP-42', 'OPS-17']);
    for (const delivery of day.deliveries) expect(delivery).toMatchObject({ state: 'DRAFT', issues: [] });
    const again = jira.dayWorklogs('work', state.selection.id, 'en');
    expect(again.deliveries.map((delivery) => delivery.id).sort()).toEqual(day.deliveries.map((delivery) => delivery.id).sort());
    service.close();
  });
});

describe('reopen day', () => {
  it('clears the reviewed mark for that date only', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    service.confirmDay('work', state.selection.id);
    expect(service.reopenDay('work', '2027-01-07').reopened).toBe(0);
    expect(service.reopenDay('work', '2027-01-08').reopened).toBeGreaterThan(0);
    expect(service.daySummaries('work', '2027-01-08', '2027-01-08').days[0]?.reviewed).toBe(false);
    service.close();
  });
});

describe('skipping a need', () => {
  it('keeps it skipped on the day and in the day list', () => {
    const service = demo();
    const [need] = service.state('work', { date: '2027-01-08' }).needs;
    expect(service.daySummaries('work', '2027-01-08', '2027-01-08').days[0]?.needs).toBe(1);
    service.dismissNeed('work', need!.id);
    service.dismissNeed('work', need!.id);
    expect(service.state('work', { date: '2027-01-08' }).needs).toEqual([]);
    expect(service.daySummaries('work', '2027-01-08', '2027-01-08').days[0]?.needs).toBe(0);
    service.close();
  });
});

describe('day list summaries', () => {
  it('splits confirmed time by project and follows the day through Jira', () => {
    const service = demo();
    const friday = () => service.daySummaries('work', '2027-01-08', '2027-01-08').days[0]!;
    expect(friday().projects).toEqual([
      { name: 'Customer Portal', color: '#6e8fff', seconds: 7200 },
      { name: 'Internal Operations', color: '#d3a15f', seconds: 2700 },
    ]);
    expect(friday().jira).toBe('none');
    const state = service.state('work', { date: '2027-01-08' });
    const jira = new JiraService({ repo: service.repo });
    const { deliveries } = jira.dayWorklogs('work', state.selection.id);
    expect(friday().jira).toBe('draft');
    for (const delivery of deliveries) jira.approveDelivery('work', delivery.id);
    expect(friday().jira).toBe('waiting');
    for (const delivery of deliveries) jira.markLogged('work', delivery.id, { jiraWorklogId: '1' });
    expect(friday().jira).toBe('logged');
    service.close();
  });
});

describe('app preferences', () => {
  it('default to finance off, shortcuts on, suggestions off and an 8 hour day', () => {
    const fresh = makeService(DEMO_NOW);
    expect(fresh.repo.getGlobalSettings().preferences).toEqual({ usualDayMinutes: 480, financeEnabled: false, shortcutsEnabled: true, suggestionsEnabled: false, timesheetName: '', timesheetEmail: '', aiAgent: '' });
    fresh.close();
    // The demo shows finance allocation, so it switches that one on.
    const service = demo();
    expect(service.repo.getGlobalSettings().preferences.financeEnabled).toBe(true);
    const next = service.repo.updateGlobalSettings({ preferences: { usualDayMinutes: 450, financeEnabled: true } });
    expect(next.preferences).toMatchObject({ usualDayMinutes: 450, financeEnabled: true, shortcutsEnabled: true });
    expect(() => service.repo.updateGlobalSettings({ preferences: { usualDayMinutes: 5 } })).toThrow(/between 60 and 960/);
    expect(() => service.repo.updateGlobalSettings({ preferences: { nope: true } })).toThrow(/Unknown preference/);
    service.close();
  });
});
