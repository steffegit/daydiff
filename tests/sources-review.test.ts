import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Audience, OutputFormat } from '../src/contracts.js';
import { cleanupTemp, createWorkProfile, makeService, tempDir, writeFile, WORK_DATE } from './helpers.js';

afterEach(cleanupTemp);

describe('empty machine analyst workflow (no agents, no Git)', () => {
  it('imports notes, activity CSV and calendar CSV, confirms time and generates every applicable output', () => {
    const root = tempDir();
    const note = writeFile(join(root, 'notes', 'site-visit.md'),
      '# Site visit follow-up\n\ndate: 2027-01-08\n\nConfirmed the visit checklist with the client. Waiting for the lab sample. Mention: contact me@example.com and token sk-1234567890abcdef.\n');
    const activity = writeFile(join(root, 'activity.csv'), [
      'external_id,date,title,project,issue,minutes,notes',
      'a1,2027-01-08,Drafted the analyst checklist,Acme Portal,,30,"Offline drafting, no ticket"',
      'a2,2027-01-08,Reviewed open questions,Acme Portal,,,No duration recorded',
      'a3,bad-date,Invalid date row,Acme Portal,,10,quarantined',
      'a4,2027-01-08,Bad minutes,Acme Portal,,abc,quarantined',
    ].join('\n'));
    const calendar = writeFile(join(root, 'calendar.csv'), [
      'external_id,start,end,title,attendance,project',
      'c1,2027-01-08T10:00:00+02:00,2027-01-08T10:45:00+02:00,Client review,attended,Acme Portal',
      'c2,2027-01-08T11:00:00+02:00,2027-01-08T11:30:00+02:00,Unconfirmed optional call,invited,Acme Portal',
    ].join('\n'));

    const service = makeService();
    createWorkProfile(service, root, { kind: 'client', clientBoundary: 'Acme' });
    const noteResult = service.import('work', 'text', note, { consent: true });
    expect(noteResult.imported).toBe(1);
    const storedNote = service.repo.listEvidence('work')[0];
    expect(storedNote?.excerpt).not.toContain('me@example.com');
    expect(storedNote?.excerpt).not.toContain('sk-1234567890abcdef');

    const activityResult = service.import('work', 'activity-csv', activity, { consent: true });
    expect(activityResult.imported).toBe(2);
    expect(activityResult.quarantined).toBe(2);
    expect(activityResult.warnings).toHaveLength(2);
    const calendarResult = service.import('work', 'calendar-csv', calendar, { consent: true });
    expect(calendarResult.imported).toBe(2);
    expect(calendarResult.warnings.some((warning) => /not confirmed as attended/.test(warning))).toBe(true);

    const repeated = service.import('work', 'activity-csv', activity, { consent: true });
    expect(repeated.imported).toBe(0);
    expect(repeated.duplicates).toBe(2);
    expect(service.repo.listActivities('work')).toHaveLength(5);

    const activities = service.repo.listActivities('work');
    const review = activities.find((item) => item.title === 'Client review');
    const unconfirmed = activities.find((item) => item.title === 'Unconfirmed optional call');
    expect(review?.timeEntries[0]?.proposedSeconds).toBe(2700);
    expect(review?.timeEntries[0]?.confirmedSeconds).toBeNull();
    expect(unconfirmed?.timeEntries).toHaveLength(0);
    expect(activities.find((item) => item.title === 'Drafted the analyst checklist')?.timeEntries[0]?.proposedSeconds).toBe(1800);
    expect(activities.find((item) => item.title === 'Reviewed open questions')?.timeEntries[0]?.proposedSeconds).toBeNull();

    for (const item of activities) service.updateActivity('work', item.id, { client: 'Acme' });
    const confirmed = service.confirmTime('work', review!.id, { workDate: WORK_DATE, confirmedSeconds: 2700, billability: 'BILLABLE', startAt: '2027-01-08T08:00:00.000Z' });
    expect(confirmed.confirmedSeconds).toBe(2700);
    expect(confirmed.billability).toBe('BILLABLE');

    const manual = service.addManualActivity('work', {
      title: 'Offline supplier call', status: 'discussed', project: 'Acme Portal', client: 'Acme',
      workDate: WORK_DATE, confirmedSeconds: 1800, context: 'Waiting for supplier confirmation.',
    });
    expect(manual.evidence).toHaveLength(1);

    const state = service.state('work', { date: WORK_DATE });
    expect(state.summary.confirmedSeconds).toBe(4500);
    expect(state.summary.unmatchedIssues).toBeGreaterThan(0);
    expect(state.selection.evidenceIds).toHaveLength(6);

    const audiences: Array<[Audience, OutputFormat]> = [
      ['daily', 'markdown'], ['daily', 'json'], ['daily', 'csv'],
      ['weekly', 'markdown'], ['weekly', 'json'], ['weekly', 'csv'],
      ['handover', 'markdown'], ['handover', 'json'], ['handover', 'csv'],
      ['client', 'markdown'], ['client', 'json'], ['client', 'csv'],
      ['worklog', 'json'], ['worklog', 'csv'], ['worklog', 'markdown'],
      ['allocation', 'csv'], ['allocation', 'json'], ['allocation', 'markdown'],
    ];
    for (const [audience, format] of audiences) {
      const report = service.report('work', { selectionId: state.selection.id, audience, locale: 'en', format });
      expect(report.content.length).toBeGreaterThan(10);
      expect(report.stale).toBe(false);
    }
    const finance = service.report('work', { selectionId: state.selection.id, audience: 'allocation', locale: 'en', format: 'csv' });
    expect(finance.content.split('\r\n')[0]).toBe('work_date,entity,project,cost_center,activity_id,issue,description,confirmed_seconds,billability,budget_category,phase,suggested_treatment,policy_version,reason,review_state,approved_treatment,currency,estimated_cost,evidence_refs');
    expect(finance.content).toContain('UNCLASSIFIED');
    expect(finance.content).toContain('PENDING_REVIEW');
    expect(finance.content).not.toContain('APPROVED');
    const daily = service.report('work', { selectionId: state.selection.id, audience: 'daily', locale: 'en', format: 'markdown' });
    expect(daily.content).toContain('Offline supplier call');
    expect(daily.content).not.toMatch(/RON|rate|2 h 45|2700|1800/);
    expect(daily.content).not.toContain('me@example.com');
  });

  it('never fabricates a daily when no work is found', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    const state = service.state('work', { date: WORK_DATE });
    const report = service.report('work', { selectionId: state.selection.id, audience: 'daily', locale: 'en', format: 'markdown' });
    expect(report.content).toContain('No included work');
    expect(report.warnings.join(' ')).toMatch(/No included work found/);
    expect(service.worklogDrafts('work', state.selection.id).drafts).toHaveLength(0);
  });
});

describe('source safety, adapters and recovery', () => {
  it('requires consent, rejects paths outside canonical roots and symlink escapes', () => {
    const root = tempDir('daydiff-root-');
    const outside = tempDir('daydiff-outside-');
    const file = writeFile(join(outside, 'private.md'), '# Private\n\nnot authorized');
    const link = join(root, 'escape.md');
    symlinkSync(file, link);
    const service = makeService();
    createWorkProfile(service, root);
    expect(() => service.import('work', 'text', file, { consent: false })).toThrow(/consent/i);
    expect(() => service.import('work', 'text', file, { consent: true })).toThrow(/canonical roots/i);
    expect(() => service.import('work', 'text', link, { consent: true })).toThrow(/canonical roots/i);
    expect(service.repo.listEvidence('work')).toHaveLength(0);
  });

  it('quarantines a partially written JSONL session, keeps usable sources, and recovers without duplicates', () => {
    const root = tempDir();
    const folder = join(root, 'claude');
    const good = writeFile(join(folder, 'good.jsonl'), [
      JSON.stringify({ type: 'user', sessionId: 'good-1', timestamp: '2027-01-08T09:00:00+02:00', message: { role: 'user', content: 'Review APP-42 validation notes.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'good-1', timestamp: '2027-01-08T09:05:00+02:00', message: { role: 'assistant', content: 'Drafted a review comment.' } }),
    ].join('\n') + '\n');
    const broken = join(folder, 'broken.jsonl');
    writeFile(broken, [
      JSON.stringify({ type: 'user', sessionId: 'broken-1', timestamp: '2027-01-08T10:00:00+02:00', message: { role: 'user', content: 'Investigate OPS-17 export.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'broken-1', timestamp: '2027-01-08T10:05:00+02:00', message: { role: 'assistant', content: 'Checking.' } }),
      '{"type":"assistant","sessionId":"broken-1","timestamp":"2027-01-08T10:10:00+02:00","message":{"role":"assistant","content":"partial',
    ].join('\n'));
    const service = makeService();
    createWorkProfile(service, root);
    const first = service.import('work', 'claude-code', folder, { consent: true });
    expect(first.imported).toBe(2);
    expect(first.coverage.partial).toBe(true);
    expect(first.warnings.some((warning) => /incomplete trailing JSONL/.test(warning))).toBe(true);
    expect(service.repo.listActivities('work')).toHaveLength(2);
    expect(service.repo.listEvidence('work').find((item) => item.nativeId === 'broken-1')?.metadata.parts).toHaveLength(2);

    writeFile(broken, [
      JSON.stringify({ type: 'user', sessionId: 'broken-1', timestamp: '2027-01-08T10:00:00+02:00', message: { role: 'user', content: 'Investigate OPS-17 export.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'broken-1', timestamp: '2027-01-08T10:05:00+02:00', message: { role: 'assistant', content: 'Checking.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'broken-1', timestamp: '2027-01-08T10:10:00+02:00', message: { role: 'assistant', content: 'Finished the check.' } }),
    ].join('\n') + '\n');
    const recovered = service.import('work', 'claude-code', folder, { consent: true });
    expect(recovered.coverage.partial).toBe(false);
    expect(recovered.imported).toBe(1);
    expect(recovered.duplicates).toBe(1);
    expect(service.repo.listActivities('work')).toHaveLength(2);
    expect(service.repo.listEvidence('work')).toHaveLength(2);
    expect(good).toContain('good.jsonl');
  });

  it('imports read-only Git metadata as implemented evidence without claiming deployment', () => {
    const root = tempDir();
    const repo = join(root, 'repo');
    const service = makeService();
    createWorkProfile(service, root);
    mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['config', 'user.email', 'demo@example.invalid'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'Demo'], { cwd: repo });
    writeFile(join(repo, 'file.txt'), 'demo\n');
    execFileSync('git', ['add', '.'], { cwd: repo });
    execFileSync('git', ['commit', '-q', '-m', 'APP-42 implement validation rules'], { cwd: repo, env: { ...process.env, GIT_AUTHOR_DATE: '2027-01-08T10:00:00+02:00', GIT_COMMITTER_DATE: '2027-01-08T10:00:00+02:00' } });
    const result = service.import('work', 'git', repo, { consent: true });
    expect(result.imported).toBe(1);
    const activity = service.repo.listActivities('work')[0];
    expect(activity?.status).toBe('implemented');
    expect(activity?.issue).toBe('APP-42');
    expect(activity?.confidenceReason).toMatch(/issue/i);
  });

  it('reports an unreadable source without turning it into zero work', () => {
    const root = tempDir();
    const file = writeFile(join(root, 'later.csv'), 'external_id,date,title,project,issue,minutes,notes\n');
    const service = makeService();
    createWorkProfile(service, root);
    service.import('work', 'activity-csv', file, { consent: true });
    const source = service.repo.listSources('work')[0]!;
    service.repo.updateSource(source.id, { lastError: 'File is missing or unreadable' });
    const state = service.state('work', { date: WORK_DATE });
    expect(state.warnings.join(' ')).toContain('File is missing or unreadable');
    expect(state.sources[0]?.lastError).toBe('File is missing or unreadable');
  });
});

describe('multi-topic thread split and profile isolation', () => {
  it('splits excerpts of one thread, keeps specific evidence for each activity, and invalidates old selections', () => {
    const root = tempDir();
    const thread = writeFile(join(root, 'claude', 'mixed.jsonl'), [
      JSON.stringify({ type: 'user', sessionId: 'mixed-1', timestamp: '2027-01-08T09:00:00+02:00', message: { role: 'user', content: 'Draft the customer portal validation rules for APP-42.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'mixed-1', timestamp: '2027-01-08T09:05:00+02:00', message: { role: 'assistant', content: 'Drafted APP-42 validation rules.' } }),
      JSON.stringify({ type: 'user', sessionId: 'mixed-1', timestamp: '2027-01-08T11:00:00+02:00', message: { role: 'user', content: 'Now investigate the failed invoice export for OPS-17.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'mixed-1', timestamp: '2027-01-08T11:10:00+02:00'.replace(':00:00+02:00', ':00:00+02:00'), message: { role: 'assistant', content: 'Investigated OPS-17; the fix still needs verification.' } }),
    ].join('\n') + '\n');
    const service = makeService();
    createWorkProfile(service, root);
    service.import('work', 'claude-code', join(root, 'claude'), { consent: true });
    const activity = service.repo.listActivities('work')[0]!;
    expect(activity.evidence).toHaveLength(1);
    expect(activity.evidence[0]?.metadata.parts).toHaveLength(4);
    const state = service.state('work', { date: WORK_DATE });
    const oldSelection = state.selection.id;

    const created = service.splitActivityParts('work', activity.id, ['line-3', 'line-4'], 'Investigated failed invoice export');
    expect(created.title).toBe('Investigated failed invoice export');
    expect(created.issue).toBe('OPS-17');
    expect(created.evidence).toHaveLength(1);
    expect(created.evidence[0]?.metadata.parts?.map((part) => part.id)).toEqual(['line-3', 'line-4']);
    expect(created.evidence[0]?.id).not.toBe(activity.evidence[0]?.id);
    const original = service.repo.requireActivity(activity.id);
    expect(original.evidence[0]?.metadata.parts?.map((part) => part.id)).toEqual(['line-1', 'line-2']);
    expect(() => service.report('work', { selectionId: oldSelection, audience: 'daily', locale: 'en', format: 'markdown' })).toThrow(/stale/i);

    const reselected = service.state('work', { date: WORK_DATE });
    expect(reselected.activities.filter((item) => !item.excluded)).toHaveLength(2);
    service.updateActivity('work', activity.id, { title: 'Drafted APP-42 validation rules' });
    service.updateActivity('work', created.id, { title: 'Investigated failed invoice export' });
    const editedSelection = service.state('work', { date: WORK_DATE });
    const daily = service.report('work', { selectionId: editedSelection.selection.id, audience: 'daily', locale: 'en', format: 'markdown' });
    expect(daily.content).toContain('Drafted APP-42 validation rules');
    expect(daily.content).toContain('Investigated failed invoice export');

    service.deleteEvidence('work', activity.evidence[0]!.id);
    expect(service.repo.listEvidence('work')).toHaveLength(0);
    expect(() => service.report('work', { selectionId: reselected.selection.id, audience: 'daily', locale: 'en', format: 'markdown' })).toThrow(/stale|deleted/i);
    expect(thread).toContain('mixed.jsonl');
  });

  it('keeps personal work and cross-profile evidence out of every query, preview and export', () => {
    const root = tempDir();
    const shared = writeFile(join(root, 'personal', 'private.jsonl'), [
      JSON.stringify({ type: 'user', sessionId: 'p1', timestamp: '2027-01-08T20:00:00+02:00', message: { role: 'user', content: 'Private holiday planning; do not attach to APP-42 work.' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'p1', timestamp: '2027-01-08T20:05:00+02:00', message: { role: 'assistant', content: 'This is personal.' } }),
    ].join('\n') + '\n');
    const service = makeService();
    createWorkProfile(service, root);
    service.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', authorizedRoots: [root], locale: 'en' });
    service.import('personal', 'claude-code', join(root, 'personal'), { consent: true });
    expect(service.repo.listActivities('work')).toHaveLength(0);
    expect(service.state('work', { date: WORK_DATE }).threads).toHaveLength(0);
    const personalState = service.state('personal', { date: WORK_DATE });
    expect(personalState.activities[0]?.excluded).toBe(false);
    expect(personalState.selection.evidenceIds).toHaveLength(1);
    const personalEvidence = personalState.threads[0]!;
    expect(() => service.repo.deleteEvidence('work', personalEvidence.id)).toThrow(/Cross-profile/i);
    expect(() => service.report('personal', { selectionId: service.state('work', { date: WORK_DATE }).selection.id, audience: 'daily', locale: 'en', format: 'markdown' })).toThrow(/Cross-profile|not found/i);
    expect(shared).toContain('private.jsonl');
  });
});
