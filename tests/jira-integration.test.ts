import { afterEach, describe, expect, it } from 'vitest';
import { DaydiffService } from '../src/app/service.js';
import { DEMO_NOW, seedDemo } from '../src/demo/seed.js';
import { JiraApiError, JiraClient, commentText, jiraConfigFromEnv } from '../src/integrations/jira-client.js';
import { JiraService, JiraWorkflowError } from '../src/integrations/jira-service.js';
import { startMockJira, type MockJiraHandle, type MockJiraOptions } from '../mock/jira/server.mjs';
import { cleanupTemp, fixturesRoot, WORK_DATE } from './helpers.js';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup(mockOptions: MockJiraOptions = {}, envOverrides: Record<string, string> = {}) {
  const mock = await startMockJira(mockOptions);
  cleanups.push(async () => { try { await mock.close(); } catch { /* already closed by test */ } });
  const env: NodeJS.ProcessEnv = {
    JIRA_BASE_URL: mock.url, JIRA_EMAIL: mock.options.email, JIRA_API_TOKEN: mock.options.token,
    JIRA_TIMEOUT_MS: '3000', ...envOverrides,
  };
  const service = new DaydiffService({ clock: () => DEMO_NOW });
  cleanups.push(() => service.close());
  seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
  const jira = new JiraService({ repo: service.repo, env });
  const state = service.state('work', { date: WORK_DATE });
  return { mock, env, service, jira, selectionId: state.selection.id };
}

function posts(mock: MockJiraHandle): number {
  return mock.state.requests.filter((item) => item.method === 'POST').length;
}
function puts(mock: MockJiraHandle): number {
  return mock.state.requests.filter((item) => item.method === 'PUT').length;
}

async function expectWorkflowError(promise: Promise<unknown>, code: string): Promise<JiraWorkflowError> {
  try { await promise; }
  catch (error) {
    expect(error).toBeInstanceOf(JiraWorkflowError);
    expect((error as JiraWorkflowError).code).toBe(code);
    return error as JiraWorkflowError;
  }
  throw new Error(`Expected JiraWorkflowError ${code}`);
}

describe('Jira Cloud REST v3 client and connection verification', () => {
  it('verifies identity, site, time tracking, permissions, timezone and rejects unsafe URLs', async () => {
    const { mock, jira } = await setup();
    const status = await jira.verifyConnection('work');
    expect(status.verified).toBe(true);
    expect(status.issues).toEqual([]);
    expect(status.baseUrl).toBe(mock.url);
    expect(status.account).toMatchObject({
      siteUrl: mock.url, accountId: 'mock-account-1', displayName: 'Demo Jira User', timeTrackingEnabled: true,
      permissions: { BROWSE_PROJECTS: true, WORK_ON_ISSUES: true },
    });
    expect(jira.connectionStatus('work').environmentConfigured).toBe(true);
    expect(JSON.stringify(jira.connectionStatus('work'))).not.toContain(mock.options.token);
    const lookup = await jira.lookupIssue('work', 'APP-42');
    expect(lookup).toMatchObject({ key: 'APP-42', summary: 'Customer portal validation rules', projectKey: 'APP', remainingEstimateSeconds: 28800 });
    await expect(jira.lookupIssue('work', 'NOPE-1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(() => jiraConfigFromEnv({ JIRA_BASE_URL: 'http://jira.example.com', JIRA_EMAIL: 'a@b.c', JIRA_API_TOKEN: 'x' })).toThrow(/https/);
    expect(() => jiraConfigFromEnv({ JIRA_BASE_URL: 'https://jira.example.com/path', JIRA_EMAIL: 'a@b.c', JIRA_API_TOKEN: 'x' })).toThrow(/origin/);
    expect(() => jiraConfigFromEnv({ JIRA_BASE_URL: 'https://jira.example.com', JIRA_EMAIL: 'a@b.c' })).toThrow(/together/);
    expect(jiraConfigFromEnv({})).toBeNull();
  });

  it('reports disabled time tracking and missing permissions instead of claiming verified', async () => {
    const { jira, selectionId } = await setup({ timeTrackingEnabled: false, denyWork: true, denyBrowse: true });
    const status = await jira.verifyConnection('work');
    expect(status.verified).toBe(false);
    expect(status.issues.map((issue) => issue.code).sort()).toEqual(['BROWSE_PERMISSION_MISSING', 'TIME_TRACKING_DISABLED', 'WORK_PERMISSION_MISSING']);
    await expectWorkflowError(Promise.resolve().then(() => jira.createProposals('work', selectionId)), 'JIRA_NOT_VERIFIED');
  });

  it('maps invalid credentials to AUTH_EXPIRED without leaking the token', async () => {
    const { mock, env } = await setup({}, { JIRA_API_TOKEN: 'wrong-token' });
    const service = new DaydiffService({ clock: () => DEMO_NOW });
    cleanups.push(() => service.close());
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const jira = new JiraService({ repo: service.repo, env });
    await expectWorkflowError(jira.verifyConnection('work'), 'AUTH_EXPIRED');
    expect(mock.state.requests.length).toBeGreaterThan(0);
    expect(mock.state.worklogs.size).toBe(0);
    expect(JSON.stringify(jira.connectionStatus('work'))).not.toContain('wrong-token');
    const client = new JiraClient({ baseUrl: mock.url, email: mock.options.email, apiToken: 'secret-value' });
    expect(() => JSON.stringify(client)).not.toContain('secret-value');
  });
});

describe('Jira delivery journal, approval and submission', () => {
  it('journals drafts before sending, requires human approval, submits with ADF comment and preserves remaining estimate', async () => {
    const { mock, jira, selectionId } = await setup();
    await jira.verifyConnection('work');
    const proposals = jira.createProposals('work', selectionId);
    expect(proposals.deliveries).toHaveLength(2);
    expect(proposals.warnings.join(' ')).toContain('1800 seconds');
    const first = proposals.deliveries.find((item) => item.issueKey === 'APP-42');
    const second = proposals.deliveries.find((item) => item.issueKey === 'OPS-17');
    expect(first?.state).toBe('DRAFT');
    expect(first?.payload).toMatchObject({ issueKey: 'APP-42', started: '2027-01-08T07:00:00.000Z', timeSpentSeconds: 5400, adjustEstimate: 'leave' });
    expect(first?.payload.comment.type).toBe('doc');
    expect(commentText(first?.payload.comment)).toBe('Drafted the customer portal validation rules');
    expect(second?.payload.issueKey).toBe('OPS-17');
    expect(mock.state.requests.filter((item) => item.method === 'POST')).toHaveLength(0);

    await expectWorkflowError(jira.submitDelivery('work', first!.id), 'APPROVAL_REQUIRED');
    expect(posts(mock)).toBe(0);
    await expectWorkflowError(jira.approveDelivery('work', 'jira_missing'), 'DELIVERY_NOT_FOUND');

    const approved = await jira.approveDelivery('work', first!.id, 'tester');
    expect(approved.state).toBe('APPROVED');
    expect(approved.approvedBy).toBe('tester');
    expect(approved.approvalTime).not.toBeNull();
    const submitted = await jira.submitDelivery('work', first!.id);
    expect(submitted.outcome).toBe('SUBMITTED');
    expect(submitted.delivery.state).toBe('SUBMITTED');
    expect(submitted.delivery.remoteId).toBe('20001');
    expect(submitted.delivery.remoteSeconds).toBe(5400);
    expect(submitted.delivery.attempts).toBe(1);
    expect(posts(mock)).toBe(1);
    const remote = mock.state.worklogs.get('20001');
    expect(remote).toMatchObject({ issueKey: 'APP-42', started: '2027-01-08T07:00:00.000Z', timeSpentSeconds: 5400 });
    expect(commentText(remote?.comment)).toBe('Drafted the customer portal validation rules');
    expect(mock.state.issues.get('APP-42')?.remainingEstimateSeconds).toBe(28800);
    expect(mock.state.issues.get('APP-42')?.timeSpentSeconds).toBe(5400);
    const events = jira.listEvents('work', first!.id).map((event) => event.event);
    expect(events).toEqual(['DRAFT_CREATED', 'APPROVED', 'SENDING', 'SUBMITTED']);
    const repeated = jira.createProposals('work', selectionId);
    expect(repeated.deliveries.map((item) => item.id)).toContain(first!.id);
    expect(repeated.deliveries.find((item) => item.id === first!.id)?.state).toBe('SUBMITTED');
    await expectWorkflowError(jira.submitDelivery('work', second!.id), 'APPROVAL_REQUIRED');
    expect(posts(mock)).toBe(1);
  });

  it('compares existing remote worklogs and blocks likely duplicate posts', async () => {
    const { mock, jira, selectionId } = await setup();
    await jira.verifyConnection('work');
    mock.state.worklogs.set('19999', {
      id: '19999', issueId: '10042', issueKey: 'APP-42', self: `${mock.url}/rest/api/3/issue/10042/worklog/19999`,
      author: { accountId: mock.options.accountId, displayName: mock.options.displayName, active: true },
      updateAuthor: { accountId: mock.options.accountId, displayName: mock.options.displayName, active: true },
      started: '2027-01-08T07:00:00.000Z', timeSpentSeconds: 5400, timeSpent: '1h 30m',
      comment: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Existing remote entry' }] }] },
      created: '2027-01-08T10:00:00.000Z', updated: '2027-01-08T10:00:00.000Z',
    });
    const first = jira.createProposals('work', selectionId).deliveries.find((item) => item.issueKey === 'APP-42')!;
    const preflight = await jira.preflightDelivery('work', first.id);
    expect(preflight.eligible).toBe(false);
    expect(preflight.remoteMatches).toHaveLength(1);
    expect(preflight.remoteMatches[0]?.id).toBe('19999');
    const error = await expectWorkflowError(jira.approveDelivery('work', first.id), 'PREFLIGHT_FAILED');
    expect(error.message).toContain('REMOTE_MATCH');
    expect(posts(mock)).toBe(0);
    expect(jira.getDelivery('work', first.id).state).toBe('DRAFT');
    expect(jira.getDelivery('work', first.id).lastErrorCode).toBe('REMOTE_MATCH');
    const reconciled = await jira.reconcileDelivery('work', first.id, { linkExisting: true });
    expect(reconciled.outcome).toBe('SUBMITTED');
    expect(reconciled.delivery.remoteId).toBe('19999');
    expect(posts(mock)).toBe(0);
  });

  it('rejects duration-only and overlapping entries before approval', async () => {
    const { jira, service, selectionId } = await setup();
    await jira.verifyConnection('work');
    const durationOnly = service.addManualActivity('work', {
      title: 'Offline follow-up without start', status: 'discussed', project: 'Internal Operations', issue: 'OPS-17',
      workDate: WORK_DATE, confirmedSeconds: 1800,
    });
    const state = service.state('work', { date: WORK_DATE });
    const draft = jira.createProposals('work', state.selection.id).deliveries.find((item) => item.activityId === durationOnly.id)!;
    expect(draft.payload.started).toBe('');
    const error = await expectWorkflowError(jira.approveDelivery('work', draft.id), 'PREFLIGHT_FAILED');
    expect(error.message).toContain('MISSING_START');

    const overlapping = service.addManualActivity('work', {
      title: 'Overlapping portal review', status: 'drafted', project: 'Customer Portal', issue: 'APP-42',
      workDate: WORK_DATE, confirmedSeconds: 3600,
    });
    const entry = overlapping.timeEntries[0]!;
    service.confirmTime('work', overlapping.id, { entryId: entry.id, workDate: WORK_DATE, confirmedSeconds: 3600, startAt: '2027-01-08T07:30:00.000Z' });
    const overlapState = service.state('work', { date: WORK_DATE });
    const overlapDraft = jira.createProposals('work', overlapState.selection.id).deliveries.find((item) => item.activityId === overlapping.id)!;
    const overlapError = await expectWorkflowError(jira.approveDelivery('work', overlapDraft.id), 'PREFLIGHT_FAILED');
    expect(overlapError.message).toMatch(/OVERLAP_UNRESOLVED|ENTRY_CHANGED/);
    expect(selectionId).toMatch(/^sel_/);
  });
});

describe('partial batch behavior', () => {
  it('submits the successful approved entry and blocks a later duplicate without replaying or losing either state', async () => {
    const { mock, jira, selectionId } = await setup();
    await jira.verifyConnection('work');
    const drafts = jira.createProposals('work', selectionId).deliveries;
    const portal = drafts.find((item) => item.issueKey === 'APP-42')!;
    const support = drafts.find((item) => item.issueKey === 'OPS-17')!;
    await jira.approveDelivery('work', portal.id);
    await jira.approveDelivery('work', support.id);
    // A remote worklog for OPS-17 appears after approval but before submission (for example from another device).
    mock.state.worklogs.set('19998', {
      id: '19998', issueId: '10017', issueKey: 'OPS-17', self: `${mock.url}/rest/api/3/issue/10017/worklog/19998`,
      author: { accountId: mock.options.accountId, displayName: mock.options.displayName, active: true },
      updateAuthor: { accountId: mock.options.accountId, displayName: mock.options.displayName, active: true },
      started: '2027-01-08T09:00:00.000Z', timeSpentSeconds: 2700, timeSpent: '45m',
      comment: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Existing remote entry' }] }] },
      created: '2027-01-08T10:00:00.000Z', updated: '2027-01-08T10:00:00.000Z',
    });
    const results = [];
    for (const item of [portal, support]) results.push({ id: item.id, ...(await jira.submitDelivery('work', item.id)) });
    expect(results[0]?.outcome).toBe('SUBMITTED');
    expect(results[1]?.outcome).toBe('BLOCKED');
    expect(results[1]?.error?.code).toBe('REMOTE_MATCH');
    expect(posts(mock)).toBe(1);
    expect(jira.getDelivery('work', portal.id).state).toBe('SUBMITTED');
    expect(jira.getDelivery('work', support.id).state).toBe('APPROVED');
    expect(jira.getDelivery('work', support.id).lastErrorCode).toBe('REMOTE_MATCH');
    expect(jira.getDelivery('work', support.id).remoteId).toBeNull();
    expect(mock.state.worklogs.size).toBe(2);
  });
});

describe('timeout reconciliation and failure handling', () => {
  it('marks a timeout after sending UNKNOWN, reconciles the remote record, and never posts twice', async () => {
    const { mock, jira, selectionId } = await setup({ delayPostMs: 300 }, { JIRA_TIMEOUT_MS: '90' });
    await jira.verifyConnection('work');
    const draft = jira.createProposals('work', selectionId).deliveries[0]!;
    await jira.approveDelivery('work', draft.id);
    const result = await jira.submitDelivery('work', draft.id);
    expect(result.outcome).toBe('UNKNOWN');
    expect(result.delivery.state).toBe('UNKNOWN');
    expect(result.error?.code).toBe('TIMEOUT');
    expect(posts(mock)).toBe(1);
    expect(mock.state.worklogs.size).toBe(1);
    await expectWorkflowError(jira.submitDelivery('work', draft.id), 'RECONCILE_REQUIRED');
    expect(posts(mock)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 350));
    const reconciled = await jira.reconcileDelivery('work', draft.id);
    expect(reconciled.outcome).toBe('SUBMITTED');
    expect(reconciled.delivery.state).toBe('SUBMITTED');
    expect(reconciled.delivery.remoteId).toBe('20001');
    expect(reconciled.delivery.attempts).toBe(1);
    expect(posts(mock)).toBe(1);
    expect(jira.listEvents('work', draft.id).map((event) => event.event)).toEqual(['DRAFT_CREATED', 'APPROVED', 'SENDING', 'OUTCOME_UNKNOWN', 'RECONCILED_FOUND']);
  });

  it('reconciles UNKNOWN with no remote record to FAILED and requires reopening plus fresh approval before a retry', async () => {
    const { mock, jira, selectionId } = await setup({ serverErrorNextPost: true });
    await jira.verifyConnection('work');
    const draft = jira.createProposals('work', selectionId).deliveries[0]!;
    await jira.approveDelivery('work', draft.id);
    const first = await jira.submitDelivery('work', draft.id);
    expect(first.outcome).toBe('UNKNOWN');
    expect(first.delivery.lastErrorCode).toBe('SERVER_ERROR');
    expect(posts(mock)).toBe(1);
    const reconciled = await jira.reconcileDelivery('work', draft.id);
    expect(reconciled.outcome).toBe('NOT_FOUND');
    expect(reconciled.delivery.state).toBe('FAILED');
    expect(reconciled.delivery.lastErrorCode).toBe('NO_REMOTE_MATCH');
    await expectWorkflowError(jira.submitDelivery('work', draft.id), 'APPROVAL_REQUIRED');
    expect(posts(mock)).toBe(1);
    const reopened = jira.reopenDelivery('work', draft.id);
    expect(reopened.state).toBe('DRAFT');
    expect(reopened.approvalTime).toBeNull();
    await expectWorkflowError(jira.submitDelivery('work', draft.id), 'APPROVAL_REQUIRED');
    expect(posts(mock)).toBe(1);
    await jira.approveDelivery('work', draft.id);
    const retried = await jira.submitDelivery('work', draft.id);
    expect(retried.outcome).toBe('SUBMITTED');
    expect(retried.delivery.state).toBe('SUBMITTED');
    expect(posts(mock)).toBe(2);
  });

  it('handles expired access, rate limiting, permission denial and offline state without losing drafts', async () => {
    const { mock, env, jira, selectionId } = await setup();
    await jira.verifyConnection('work');
    const draft = jira.createProposals('work', selectionId).deliveries.find((item) => item.issueKey === 'APP-42')!;
    await jira.approveDelivery('work', draft.id);

    env.JIRA_API_TOKEN = 'expired-token';
    const expired = await jira.submitDelivery('work', draft.id);
    expect(expired.outcome).toBe('BLOCKED');
    expect(expired.delivery.state).toBe('APPROVED');
    expect(expired.delivery.lastErrorCode).toBe('AUTH_EXPIRED');
    expect(posts(mock)).toBe(0);
    env.JIRA_API_TOKEN = mock.options.token;

    mock.options.rateLimitNextPost = true;
    const limited = await jira.submitDelivery('work', draft.id);
    expect(limited.outcome).toBe('FAILED');
    expect(limited.delivery.state).toBe('FAILED');
    expect(limited.delivery.lastErrorCode).toBe('RATE_LIMITED');
    expect(posts(mock)).toBe(1);
    expect(mock.state.worklogs.size).toBe(0);
    const reopened = jira.reopenDelivery('work', draft.id);
    expect(reopened.state).toBe('DRAFT');
    mock.options.denyWork = true;
    const denied = await expectWorkflowError(jira.approveDelivery('work', draft.id), 'PREFLIGHT_FAILED');
    expect(denied.message).toContain('WORK_PERMISSION_MISSING');
    expect(jira.getDelivery('work', draft.id).state).toBe('DRAFT');
    mock.options.denyWork = false;
    await jira.approveDelivery('work', draft.id);
    expect((await jira.submitDelivery('work', draft.id)).outcome).toBe('SUBMITTED');
    expect(posts(mock)).toBe(2);

    const second = jira.createProposals('work', selectionId).deliveries.find((item) => item.issueKey === 'OPS-17')!;
    await jira.approveDelivery('work', second.id);
    await mock.close();
    const offline = await jira.submitDelivery('work', second.id);
    expect(offline.outcome).toBe('BLOCKED');
    expect(offline.delivery.state).toBe('APPROVED');
    expect(offline.delivery.lastErrorCode).toBe('NETWORK');
    expect(jira.getDelivery('work', second.id).payloadDigest).toBe(second.payloadDigest);
  });
});

describe('explicit correction flow', () => {
  it('updates a submitted remote worklog only after local correction approval and supersedes the old delivery', async () => {
    const { mock, service, jira, selectionId } = await setup();
    await jira.verifyConnection('work');
    const original = jira.createProposals('work', selectionId).deliveries.find((item) => item.issueKey === 'APP-42')!;
    await jira.approveDelivery('work', original.id);
    expect((await jira.submitDelivery('work', original.id)).outcome).toBe('SUBMITTED');
    await expectWorkflowError(Promise.resolve().then(() => jira.createCorrection('work', original.id)), 'NO_CHANGES');

    const activity = service.repo.requireActivity(original.activityId);
    service.updateActivity('work', activity.id, { title: 'Drafted portal validation rules and field checks' });
    const entry = service.repo.requireTimeEntry(original.timeEntryId);
    service.confirmTime('work', activity.id, {
      entryId: entry.id, workDate: WORK_DATE, confirmedSeconds: 4500, startAt: entry.startAt ?? undefined,
    });
    const correction = jira.createCorrection('work', original.id);
    expect(correction).toMatchObject({ state: 'DRAFT', operation: 'UPDATE', parentDeliveryId: original.id, remoteId: '20001', durationSeconds: 4500 });
    expect(commentText(correction.payload.comment)).toBe('Drafted portal validation rules and field checks');
    expect(correction.payload.timeSpentSeconds).toBe(4500);
    await expectWorkflowError(jira.submitDelivery('work', correction.id), 'APPROVAL_REQUIRED');
    const preflight = await jira.preflightDelivery('work', correction.id);
    expect(preflight.eligible, JSON.stringify(preflight.issues)).toBe(true);
    await jira.approveDelivery('work', correction.id);
    const updated = await jira.submitDelivery('work', correction.id);
    expect(updated.outcome).toBe('SUBMITTED');
    expect(updated.delivery.remoteId).toBe('20001');
    expect(posts(mock)).toBe(1);
    expect(puts(mock)).toBe(1);
    const remote = mock.state.worklogs.get('20001');
    expect(remote?.timeSpentSeconds).toBe(4500);
    expect(commentText(remote?.comment)).toBe('Drafted portal validation rules and field checks');
    expect(mock.state.issues.get('APP-42')?.remainingEstimateSeconds).toBe(28800);
    expect(jira.getDelivery('work', original.id).state).toBe('SUPERSEDED');
    expect(jira.listEvents('work', correction.id).map((event) => event.event)).toEqual(['CORRECTION_CREATED', 'APPROVED', 'SENDING', 'SUBMITTED']);
  });
});
