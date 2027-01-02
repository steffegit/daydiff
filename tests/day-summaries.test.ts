import { afterEach, describe, expect, it } from 'vitest';
import { seedDemo, DEMO_NOW } from '../src/demo/seed.js';
import { cleanupTemp, fixturesRoot, makeService } from './helpers.js';

afterEach(() => { cleanupTemp(); });

describe('day summaries for the day list and calendar', () => {
  it('reports evidence, confirmed time, working days, holidays and the server date', () => {
    const service = makeService(DEMO_NOW);
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const result = service.daySummaries('work', '2027-01-01', '2027-01-11');
    expect(result.today).toBe('2027-01-11');
    expect(result.days).toHaveLength(11);
    const byDate = new Map(result.days.map((day) => [day.date, day]));
    const friday = byDate.get('2027-01-08');
    expect(friday).toMatchObject({ evidenceCount: 5, confirmedSeconds: 9900, reviewed: false, workingDay: true, holiday: false });
    expect(byDate.get('2027-01-01')).toMatchObject({ holiday: true, workingDay: false, evidenceCount: 0 });
    expect(byDate.get('2027-01-09')).toMatchObject({ workingDay: false, evidenceCount: 0, confirmedSeconds: 0 });
    service.close();
  });

  it('marks a day reviewed once its daily update is finalized', () => {
    const service = makeService(DEMO_NOW);
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const state = service.state('work', { date: '2027-01-08' });
    service.finalize('work', state.selection.id);
    const friday = service.daySummaries('work', '2027-01-08', '2027-01-08').days[0];
    expect(friday?.reviewed).toBe(true);
    expect(() => service.daySummaries('work', '2027-01-09', '2027-01-08')).toThrow();
    service.close();
  });
});

describe('day summaries default range', () => {
  it('defaults to the seven weeks ending on the server date', () => {
    const service = makeService(DEMO_NOW);
    seedDemo(service, fixturesRoot(), { dbPath: ':memory:' });
    const result = service.daySummaries('work');
    expect(result.days.at(-1)?.date).toBe('2027-01-11');
    expect(result.days).toHaveLength(49);
    service.close();
  });
});
