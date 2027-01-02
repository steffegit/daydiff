import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from '../src/web/shell/quickAdd.js';

describe('quick add', () => {
  it('reads a duration, an issue key and the rest as the title', () => {
    expect(parseQuickAdd('1h30 APP-42 review with Ana')).toEqual({ title: 'Review with Ana', seconds: 5400, issue: 'APP-42' });
    expect(parseQuickAdd('call with the client 45m')).toEqual({ title: 'Call with the client', seconds: 2700, issue: null });
    expect(parseQuickAdd('1.5h ops-17')).toEqual({ title: 'OPS-17', seconds: 5400, issue: 'OPS-17' });
    expect(parseQuickAdd('2 hours planning')).toEqual({ title: 'Planning', seconds: 7200, issue: null });
    expect(parseQuickAdd('standup 15 min')).toEqual({ title: 'Standup', seconds: 900, issue: null });
  });

  it('ignores searches without a duration and durations out of range', () => {
    expect(parseQuickAdd('settings')).toBeNull();
    expect(parseQuickAdd('Fri 8 Jan')).toBeNull();
    expect(parseQuickAdd('20h something')).toBeNull();
    expect(parseQuickAdd('30m')).toBeNull();
  });
});
