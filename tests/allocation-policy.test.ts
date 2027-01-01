import { afterEach, describe, expect, it } from 'vitest';
import type { Allocation, PolicyDocument } from '../src/contracts.js';
import { validatePolicy } from '../src/allocation/policy.js';
import { seedDemo, DEMO_NOW } from '../src/demo/seed.js';
import { cleanupTemp, createWorkProfile, fixturesRoot, makeService, tempDir, WORK_DATE } from './helpers.js';

afterEach(cleanupTemp);

function policy(overrides: Partial<PolicyDocument> = {}): PolicyDocument {
  return {
    schemaVersion: '1.0', version: 'TEST-1', entity: 'Demo Entity', reportingBasis: 'Management estimate',
    effectiveFrom: '2027-01-01', effectiveTo: '2027-01-31', reviewer: 'Controller', sourceReference: 'Dated register 2027-01',
    projects: [
      { name: 'Alpha', entity: 'Demo Entity', costCenter: 'ALPHA', budgetCategory: 'Capital budget', phase: 'Build', hourlyCostRate: '100', currency: 'RON' },
      { name: 'Beta', entity: 'Demo Entity', costCenter: 'BETA', budgetCategory: 'Operating budget', phase: 'Run', currency: 'RON' },
      { name: 'Gamma', entity: 'Demo Entity', costCenter: 'GAMMA', budgetCategory: 'Operating budget', phase: 'Run', hourlyCostRate: '50', currency: 'EUR' },
    ],
    rules: [
      { project: 'Alpha', phase: 'Build', from: '2027-01-01', to: '2027-01-31', suggestion: 'CAPEX_CANDIDATE', rationale: 'Alpha build in January' },
      { project: 'Beta', phase: 'Run', suggestion: 'OPEX_CANDIDATE', rationale: 'Beta routine operations' },
      { project: 'Gamma', phase: 'Run', suggestion: 'OPEX_CANDIDATE', rationale: 'Gamma routine workshop' },
    ],
    ...overrides,
  };
}

describe('allocation policy validation and classification', () => {
  it('validates policy documents and never accepts a project name or keyword without a rule', () => {
    expect(() => validatePolicy({ schemaVersion: '2.0' })).toThrow(/schemaVersion/);
    expect(() => validatePolicy({ ...policy(), rules: [{ project: 'Alpha', rationale: 'missing suggestion' }] })).toThrow(/suggestion/);
    expect(() => validatePolicy({ ...policy(), projects: [{ ...policy().projects[0], hourlyCostRate: '-5' }] })).toThrow(/hourlyCostRate/);
    expect(() => validatePolicy({ ...policy(), effectiveTo: '2026-12-01' })).toThrow(/effectiveTo/);
    expect(() => validatePolicy({ ...policy(), rules: [{ project: 'Alpha', suggestion: 'CAPEX', rationale: 'bad value' }] })).toThrow(/allowed/);
    expect(validatePolicy(policy()).version).toBe('TEST-1');
  });

  it('keeps missing rates unknown, separates currencies, and sends unknown or out-of-window work to review', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    service.addManualActivity('work', { title: 'Built feature', status: 'implemented', project: 'Alpha', workDate: WORK_DATE, confirmedSeconds: 3600 });
    service.addManualActivity('work', { title: 'Routine support', status: 'investigated', project: 'Beta', workDate: WORK_DATE, confirmedSeconds: 1800 });
    service.addManualActivity('work', { title: 'Client workshop', status: 'discussed', project: 'Gamma', workDate: WORK_DATE, confirmedSeconds: 1800 });
    service.addManualActivity('work', { title: 'Unknown project work', status: 'drafted', project: 'Rogue', workDate: WORK_DATE, confirmedSeconds: 900 });
    service.addManualActivity('work', { title: 'Old project work', status: 'implemented', project: 'Alpha', workDate: '2027-02-01', confirmedSeconds: 600 });
    service.importPolicy('work', policy());

    const allocations = service.repo.listAllocations('work');
    expect(allocations).toHaveLength(5);
    expect(allocations.reduce((sum, item) => sum + item.seconds, 0)).toBe(3600 + 1800 + 1800 + 900 + 600);
    const byProject = (name: string, seconds?: number) => allocations.find((item) => item.project === name && (seconds === undefined || item.seconds === seconds));
    expect(byProject('Alpha', 3600)).toMatchObject({ suggestion: 'CAPEX_CANDIDATE', estimatedCost: '100.00', currency: 'RON', budgetCategory: 'Capital budget', approvedTreatment: null });
    expect(byProject('Beta')).toMatchObject({ suggestion: 'OPEX_CANDIDATE', estimatedCost: null, currency: 'RON' });
    expect(byProject('Beta')?.rationale).toMatch(/rate is missing/);
    expect(byProject('Gamma')).toMatchObject({ suggestion: 'OPEX_CANDIDATE', estimatedCost: '25.00', currency: 'EUR' });
    expect(byProject('Rogue')).toMatchObject({ suggestion: 'UNCLASSIFIED', estimatedCost: null, policyVersion: 'TEST-1', approvedTreatment: null });
    expect(byProject('Rogue')?.rationale).toMatch(/Unknown project/);
    expect(byProject('Alpha', 600)).toMatchObject({ suggestion: 'UNCLASSIFIED', estimatedCost: '16.67', approvedTreatment: null });
    expect(byProject('Alpha', 600)?.rationale).toMatch(/outside policy/);

    const state = service.state('work', { date: WORK_DATE });
    const report = service.report('work', { selectionId: state.selection.id, audience: 'allocation', locale: 'en', format: 'json' });
    const parsed = JSON.parse(report.content) as { rows: Allocation[]; totals: Array<{ currency: string; seconds: number; estimatedCost: string | null; missingRate: number }> };
    const ron = parsed.totals.find((total) => total.currency === 'RON');
    const eur = parsed.totals.find((total) => total.currency === 'EUR');
    const unknownCurrency = parsed.totals.find((total) => total.currency === null);
    expect(ron).toMatchObject({ currency: 'RON', seconds: 3600 + 1800, estimatedCost: '100.00', missingRate: 1 });
    expect(eur).toEqual({ currency: 'EUR', seconds: 1800, estimatedCost: '25.00', missingRate: 0 });
    expect(unknownCurrency).toMatchObject({ currency: null, seconds: 900, estimatedCost: null, missingRate: 1 });
    expect(parsed.rows.every((row) => row.reviewState === 'PENDING_REVIEW' && row.approvedTreatment === null)).toBe(true);
  });

  it('gives an explicit exclusion precedence over a positive rule', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    service.addManualActivity('work', { title: 'Routine support', status: 'investigated', project: 'Beta', workDate: WORK_DATE, confirmedSeconds: 1800 });
    const withExclusion = policy({
      version: 'TEST-2',
      rules: [
        { project: 'Beta', phase: 'Run', suggestion: 'OPEX_CANDIDATE', rationale: 'Normally routine operations' },
        { project: 'Beta', phase: 'Run', exclude: true, rationale: 'Controller excluded this activity pending review' },
      ],
    });
    service.importPolicy('work', withExclusion);
    const allocation = service.repo.listAllocations('work')[0]!;
    expect(allocation.suggestion).toBe('UNCLASSIFIED');
    expect(allocation.rationale).toMatch(/Explicit exclusion/);
    expect(allocation.approvedTreatment).toBeNull();
  });

  it('does not treat a capital project budget as an approved or suggested treatment without a rule', () => {
    const root = tempDir();
    const service = makeService();
    createWorkProfile(service, root);
    service.addManualActivity('work', { title: 'Unmatched workshop', status: 'discussed', project: 'Alpha', workDate: WORK_DATE, confirmedSeconds: 1800 });
    const withoutRule = policy({ version: 'TEST-3', rules: [] });
    service.importPolicy('work', withoutRule);
    const allocation = service.repo.listAllocations('work')[0]!;
    expect(allocation.budgetCategory).toBe('Capital budget');
    expect(allocation.suggestion).toBe('UNCLASSIFIED');
    expect(allocation.approvedTreatment).toBeNull();
    expect(allocation.estimatedCost).toBe('50.00');
  });
});

describe('allocation line splitting', () => {
  it('requires exact reconciliation, reclassifies each line, and keeps total seconds balanced', () => {
    const service = makeService(DEMO_NOW);
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const allocations = service.repo.listAllocations('work');
    const portal = allocations.find((item) => item.project === 'Customer Portal' && item.seconds === 5400)!;
    expect(portal.seconds).toBe(5400);
    expect(() => service.splitAllocation('work', portal.id, [
      { seconds: 3000, phase: 'Build', workType: 'drafted' }, { seconds: 2000, phase: 'Support', workType: 'support' },
    ])).toThrow(/reconcile exactly/);
    expect(() => service.splitAllocation('work', portal.id, [
      { seconds: 3600, phase: 'Build', workType: 'drafted' }, { seconds: 1800.5, phase: 'Support', workType: 'support' },
    ])).toThrow(/whole seconds/);

    const split = service.splitAllocation('work', portal.id, [
      { seconds: 3600, phase: 'Build', workType: 'drafted' }, { seconds: 1800, phase: 'Support', workType: 'support' },
    ]);
    expect(split).toHaveLength(4);
    expect(split.reduce((sum, item) => sum + item.seconds, 0)).toBe(9900);
    const lines = split.filter((item) => item.id === portal.id || item.parentId === portal.id);
    expect(lines).toHaveLength(2);
    expect(lines.reduce((sum, item) => sum + item.seconds, 0)).toBe(5400);
    expect(lines.map((item) => item.suggestion).sort()).toEqual(['CAPEX_CANDIDATE', 'UNCLASSIFIED']);
    expect(lines.map((item) => item.phase).sort()).toEqual(['Build', 'Support']);
    expect(lines.every((item) => item.approvedTreatment === null && item.reviewState === 'PENDING_REVIEW')).toBe(true);

    const state = service.state('work', { date: WORK_DATE });
    expect(state.summary.confirmedSeconds).toBe(9900);
    const report = service.report('work', { selectionId: state.selection.id, audience: 'allocation', locale: 'en', format: 'json' });
    const parsed = JSON.parse(report.content) as { rows: Array<{ project: string; issue: string | null; seconds: number; suggestion: string }>; totals: Array<{ currency: string; estimatedCost: string; seconds: number }> };
    expect(parsed.rows).toHaveLength(4);
    expect(parsed.rows.reduce((sum, item) => sum + item.seconds, 0)).toBe(9900);
    expect(parsed.totals[0]?.estimatedCost).toBe('330.00');
  });
});
