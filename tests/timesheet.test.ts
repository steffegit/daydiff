import { afterEach, describe, expect, it } from 'vitest';
import { seedDemo, DEMO_NOW } from '../src/demo/seed.js';
import { parseCsv } from '../src/util/csv.js';
import { cleanupTemp, fixturesRoot, makeService } from './helpers.js';

afterEach(() => { cleanupTemp(); });

function demo() {
  const service = makeService(DEMO_NOW);
  seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
  return service;
}

function table(content: string): string[][] { return parseCsv(content).map((row) => row.values); }

describe('timesheet output and time tracker files', () => {
  it('lists confirmed time as a Markdown table with a total', () => {
    const service = demo();
    const state = service.state('work', { date: '2027-01-08' });
    const report = service.report('work', { selectionId: state.selection.id, audience: 'timesheet', locale: 'en' });
    expect(report.format).toBe('markdown');
    expect(report.content).toContain('# Timesheet · 2027-01-08');
    expect(report.content).toContain('| Start | Time | Issue | Work |');
    expect(report.content).toContain('(Northwind / Customer Portal)');
    expect(report.content).toContain('APP-42');
    expect(report.content).toMatch(/\*\*Total:\*\* \d+h/);
    service.close();
  });

  it('writes Harvest, Toggl and Clockify imports with each product’s columns', () => {
    const service = demo();
    service.updateSettings({ preferences: { timesheetName: 'Ana Maria Pop', timesheetEmail: 'ana@example.com' } });
    const selectionId = service.state('work', { date: '2027-01-08' }).selection.id;

    const harvest = service.report('work', { selectionId, audience: 'timesheet', format: 'harvest', locale: 'en' });
    const [harvestHead, ...harvestRows] = table(harvest.content);
    expect(harvestHead).toEqual(['Date', 'Client', 'Project', 'Task', 'Notes', 'Hours', 'First name', 'Last name']);
    expect(harvestRows.length).toBeGreaterThan(0);
    expect(harvestRows[0]![0]).toBe('2027-01-08');
    expect(harvestRows[0]![5]).toMatch(/^\d+(\.\d{1,2})?$/);
    expect(harvestRows[0]!.slice(6)).toEqual(['Ana Maria', 'Pop']);
    expect(harvest.warnings).toEqual([]);

    const toggl = service.report('work', { selectionId, audience: 'timesheet', format: 'toggl', locale: 'en' });
    const [togglHead, togglRow] = table(toggl.content);
    expect(togglHead).toEqual(['Email', 'Client', 'Project', 'Task', 'Description', 'Billable', 'Start date', 'Start time', 'Duration', 'Tags']);
    expect(togglRow![0]).toBe('ana@example.com');
    expect(togglRow![6]).toBe('2027-01-08');
    expect(togglRow![7]).toMatch(/^\d\d:\d\d:\d\d$/);
    expect(togglRow![8]).toMatch(/^\d\d:\d\d:\d\d$/);

    const clockify = service.report('work', { selectionId, audience: 'timesheet', format: 'clockify', locale: 'en' });
    const [clockifyHead, clockifyRow] = table(clockify.content);
    expect(clockifyHead).toEqual(['Email', 'Project', 'Client', 'Task', 'Description', 'Tag', 'Billable', 'Start date', 'Start time', 'Duration']);
    expect(clockifyRow![7]).toBe('01/08/2027');
    expect(clockifyRow![8]).toMatch(/^\d\d:\d\d$/);
    expect(clockifyRow![9]).toMatch(/^\d\d:\d\d$/);

    // Every format covers the same confirmed seconds.
    const hours = harvestRows.reduce((sum, row) => sum + Number(row[5]), 0);
    const clock = (value: string) => { const [h, m, s = '0'] = value.split(':'); return Number(h) * 3600 + Number(m) * 60 + Number(s); };
    const togglSeconds = table(toggl.content).slice(1).reduce((sum, row) => sum + clock(row[8]!), 0);
    expect(Math.abs(hours * 3600 - togglSeconds)).toBeLessThan(60 * harvestRows.length);
    service.close();
  });

  it('warns when the tracker cannot match the person and refuses tracker formats elsewhere', () => {
    const service = demo();
    const selectionId = service.state('work', { date: '2027-01-08' }).selection.id;
    expect(service.report('work', { selectionId, audience: 'timesheet', format: 'toggl', locale: 'en' }).warnings.join(' ')).toMatch(/email/i);
    expect(service.report('work', { selectionId, audience: 'timesheet', format: 'harvest', locale: 'en' }).warnings.join(' ')).toMatch(/name/i);
    expect(() => service.report('work', { selectionId, audience: 'daily', format: 'harvest', locale: 'en' })).toThrow(/only for the timesheet/);
    expect(() => service.updateSettings({ preferences: { timesheetEmail: 'not an email' } })).toThrow(/email/);
    service.close();
  });

  it('leaves out time that is not confirmed and says so', () => {
    const service = demo();
    service.repo.db.prepare('UPDATE time_entries SET confirmed_seconds=NULL').run();
    const selectionId = service.state('work', { date: '2027-01-08' }).selection.id;
    const report = service.report('work', { selectionId, audience: 'timesheet', format: 'csv', locale: 'ro' });
    expect(table(report.content)).toHaveLength(1);
    expect(report.warnings.join(' ')).toMatch(/not confirmed/);
    expect(service.report('work', { selectionId, audience: 'timesheet', locale: 'ro' }).content).toContain('Nu există timp confirmat');
    service.close();
  });
});
