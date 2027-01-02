import { afterEach, describe, expect, it } from 'vitest';
import { DaydiffService } from '../src/app/service.js';
import { DEMO_NOW, seedDemo } from '../src/demo/seed.js';
import { JiraService, JiraWorkflowError, jiraDuration } from '../src/integrations/jira-service.js';
import { fixturesRoot, WORK_DATE } from './helpers.js';

const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });

function setup() {
  const service = new DaydiffService({ clock: () => DEMO_NOW });
  cleanups.push(() => service.close());
  seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
  const jira = new JiraService({ repo: service.repo });
  const state = service.state('work', { date: WORK_DATE });
  return { service, jira, selectionId: state.selection.id };
}

function expectCode(run: () => unknown, code: string): JiraWorkflowError {
  try { run(); }
  catch (error) {
    expect(error).toBeInstanceOf(JiraWorkflowError);
    expect((error as JiraWorkflowError).code).toBe(code);
    return error as JiraWorkflowError;
  }
  throw new Error(`Expected JiraWorkflowError ${code}`);
}

describe('Jira worklog handoff (posted by the agent through a Jira MCP server)', () => {
  it('formats durations the way Jira writes them', () => {
    expect(jiraDuration(5400)).toBe('1h 30m');
    expect(jiraDuration(2700)).toBe('45m');
    expect(jiraDuration(7200)).toBe('2h');
    expect(jiraDuration(20)).toBe('1m');
  });

  it('prepares drafts from confirmed time shaped for a Jira add-worklog tool', () => {
    const { jira, selectionId } = setup();
    const proposals = jira.createProposals('work', selectionId);
    expect(proposals.deliveries).toHaveLength(2);
    expect(proposals.warnings.join(' ')).toContain('1800 seconds');
    const portal = proposals.deliveries.find((item) => item.issueKey === 'APP-42')!;
    expect(portal.state).toBe('DRAFT');
    expect(portal.payload).toEqual({
      issueKey: 'APP-42', started: '2027-01-08T07:00:00.000Z', timeSpentSeconds: 5400, timeSpent: '1h 30m',
      comment: 'Drafted the customer portal validation rules',
    });
    const again = jira.createProposals('work', selectionId);
    expect(again.deliveries.map((item) => item.id).sort()).toEqual(proposals.deliveries.map((item) => item.id).sort());
  });

  it('offers the agent only human-approved worklogs and never offers a logged one again', () => {
    const { jira, selectionId } = setup();
    const drafts = jira.createProposals('work', selectionId).deliveries;
    const portal = drafts.find((item) => item.issueKey === 'APP-42')!;
    const ops = drafts.find((item) => item.issueKey === 'OPS-17')!;

    expect(jira.readyWorklogs('work').ready).toHaveLength(0);
    expectCode(() => jira.markLogged('work', portal.id), 'APPROVAL_REQUIRED');
    expectCode(() => jira.approveDelivery('work', 'jira_missing'), 'DELIVERY_NOT_FOUND');

    const approved = jira.approveDelivery('work', portal.id, 'tester');
    expect(approved).toMatchObject({ state: 'APPROVED', approvedBy: 'tester' });
    expectCode(() => jira.approveDelivery('work', portal.id), 'INVALID_STATE');

    const ready = jira.readyWorklogs('work');
    expect(ready.ready.map((item) => item.deliveryId)).toEqual([portal.id]);
    expect(ready.ready[0]?.worklog.timeSpent).toBe('1h 30m');
    expect(ready.ready.some((item) => item.deliveryId === ops.id)).toBe(false);

    const logged = jira.markLogged('work', portal.id, { jiraWorklogId: '20001' });
    expect(logged.alreadyLogged).toBe(false);
    expect(logged.delivery).toMatchObject({ state: 'SUBMITTED', remoteId: '20001' });
    expect(logged.delivery.loggedAt).not.toBeNull();
    expect(jira.markLogged('work', portal.id).alreadyLogged).toBe(true);
    expect(jira.readyWorklogs('work').ready).toHaveLength(0);
    expect(jira.listEvents('work', portal.id).map((event) => event.event)).toEqual(['DRAFT_CREATED', 'APPROVED', 'LOGGED']);

    const refreshed = jira.createProposals('work', selectionId);
    expect(refreshed.deliveries.find((item) => item.id === portal.id)?.state).toBe('SUBMITTED');
  });

  it('blocks approved worklogs whose reviewed time changed and does not re-draft logged time', () => {
    const { jira, service } = setup();
    const state = service.state('work', { date: WORK_DATE });
    const portal = jira.createProposals('work', state.selection.id).deliveries.find((item) => item.issueKey === 'APP-42')!;
    jira.approveDelivery('work', portal.id);

    const activity = service.state('work', { date: WORK_DATE }).activities.find((item) => item.id === portal.activityId)!;
    const entry = activity.timeEntries[0]!;
    service.confirmTime('work', activity.id, { entryId: entry.id, workDate: WORK_DATE, confirmedSeconds: 3600, startAt: entry.startAt });

    const ready = jira.readyWorklogs('work');
    expect(ready.ready).toHaveLength(0);
    expect(ready.blocked[0]?.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['ENTRY_CHANGED', 'DURATION_CHANGED']));
    expectCode(() => jira.markLogged('work', portal.id), 'DRAFT_NOT_READY');

    const next = service.state('work', { date: WORK_DATE });
    const redrafted = jira.createProposals('work', next.selection.id).deliveries.find((item) => item.issueKey === 'APP-42')!;
    expect(redrafted.id).not.toBe(portal.id);
    expect(redrafted.durationSeconds).toBe(3600);
    expect(jira.getDelivery('work', portal.id).state).toBe('SUPERSEDED');

    jira.approveDelivery('work', redrafted.id);
    jira.markLogged('work', redrafted.id);
    const changedAgain = service.state('work', { date: WORK_DATE }).activities.find((item) => item.id === portal.activityId)!;
    service.confirmTime('work', changedAgain.id, { entryId: entry.id, workDate: WORK_DATE, confirmedSeconds: 2700, startAt: entry.startAt });
    const after = jira.createProposals('work', service.state('work', { date: WORK_DATE }).selection.id);
    expect(after.deliveries.find((item) => item.issueKey === 'APP-42')?.id).toBe(redrafted.id);
    expect(after.warnings.join(' ')).toContain('changed after it was logged');
  });

  it('refuses to approve entries without a reviewed start or with unresolved overlap', () => {
    const { jira, service } = setup();
    const durationOnly = service.addManualActivity('work', {
      title: 'Offline follow-up without start', status: 'discussed', project: 'Internal Operations', issue: 'OPS-17',
      workDate: WORK_DATE, confirmedSeconds: 1800,
    });
    const draft = jira.createProposals('work', service.state('work', { date: WORK_DATE }).selection.id).deliveries.find((item) => item.activityId === durationOnly.id)!;
    expect(draft.payload.started).toBe('');
    expect(expectCode(() => jira.approveDelivery('work', draft.id), 'DRAFT_NOT_READY').message).toContain('start time');
    expect(jira.getDelivery('work', draft.id).lastErrorCode).toBe('MISSING_START');

    const overlapping = service.addManualActivity('work', {
      title: 'Overlapping portal review', status: 'drafted', project: 'Customer Portal', issue: 'APP-42',
      workDate: WORK_DATE, confirmedSeconds: 3600,
    });
    const entry = overlapping.timeEntries[0]!;
    service.confirmTime('work', overlapping.id, { entryId: entry.id, workDate: WORK_DATE, confirmedSeconds: 3600, startAt: '2027-01-08T07:30:00.000Z' });
    const overlapDraft = jira.createProposals('work', service.state('work', { date: WORK_DATE }).selection.id).deliveries.find((item) => item.activityId === overlapping.id)!;
    expect(expectCode(() => jira.approveDelivery('work', overlapDraft.id), 'DRAFT_NOT_READY').message).toMatch(/overlapping|changed/i);
  });

  it('discards drafts and keeps profiles apart', () => {
    const { jira, service, selectionId } = setup();
    const draft = jira.createProposals('work', selectionId).deliveries[0]!;
    expect(jira.discardDelivery('work', draft.id).state).toBe('REJECTED');
    expect(jira.discardDelivery('work', draft.id).state).toBe('REJECTED');
    expectCode(() => jira.approveDelivery('work', draft.id), 'INVALID_STATE');
    service.initProfile({ id: 'other', timezone: 'Europe/Bucharest', locale: 'en', authorizedRoots: [fixturesRoot()] });
    expectCode(() => jira.getDelivery('other', draft.id), 'E_CROSS_PROFILE');
  });
});
