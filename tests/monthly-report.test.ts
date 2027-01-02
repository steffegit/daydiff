import { afterEach, describe, expect, it } from 'vitest';
import { seedDemo, DEMO_NOW } from '../src/demo/seed.js';
import { monthBounds, monthlyReportHtml } from '../src/reports/monthly.js';
import { cleanupTemp, fixturesRoot, makeService } from './helpers.js';

afterEach(() => { cleanupTemp(); });

function demo() {
  const service = makeService(DEMO_NOW);
  seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
  return service;
}

describe('monthly report', () => {
  it('knows the first and last day of any month', () => {
    expect(monthBounds('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(() => monthBounds('2027-13')).toThrow(/YYYY-MM/);
  });

  it('adds up confirmed time by project, issue and day, leaving private work out', () => {
    const service = demo();
    service.updateSettings({ preferences: { timesheetName: 'Ana Pop' } });
    const report = service.monthlyReport('work', '2027-01', 'en');
    expect(report.person).toBe('Ana Pop');
    expect(report.totalSeconds).toBe(9900);
    expect(report.daysWorked).toBe(1);
    expect(report.projects.map((project) => [project.name, project.seconds])).toEqual([['Customer Portal', 7200], ['Internal Operations', 2700]]);
    expect(report.projects[0]?.color).toBe('#6e8fff');
    expect(report.issues.map((issue) => issue.key)).toEqual(['APP-42', 'OPS-17']);
    expect(report.days[0]).toMatchObject({ date: '2027-01-08', seconds: 9900 });
    expect(report.unconfirmedDays).toEqual(['2027-01-08']);
    expect(JSON.stringify(report)).not.toMatch(/hidden personal/i);
    service.confirmDay('work', service.state('work', { date: '2027-01-08' }).selection.id);
    expect(service.monthlyReport('work', '2027-01').unconfirmedDays).toEqual([]);
    expect(service.monthlyReport('work', '2026-12').totalSeconds).toBe(0);
    service.close();
  });

  it('renders a self-contained page that cannot run scripts, in either language', () => {
    const service = demo();
    const html = monthlyReportHtml(service.monthlyReport('work', '2027-01', 'ro'));
    expect(html).toContain('<html lang="ro">');
    expect(html).toContain('Raport de activitate');
    expect(html).toContain('ianuarie 2027');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script|https?:\/\//i);
    const empty = monthlyReportHtml(service.monthlyReport('work', '2026-12', 'en'));
    expect(empty).toContain('No confirmed time this month.');
    service.close();
  });

  it('escapes work titles', () => {
    const service = demo();
    service.repo.db.prepare("UPDATE activities SET title='<img src=x onerror=alert(1)>' WHERE issue='APP-42'").run();
    const html = monthlyReportHtml(service.monthlyReport('work', '2027-01', 'en'));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    service.close();
  });
});
