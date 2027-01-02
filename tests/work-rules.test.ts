import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkRules, workspaceOf } from '../src/app/rules.js';
import { cleanupTemp, makeService, tempDir, writeFile } from './helpers.js';

afterEach(() => { cleanupTemp(); });

describe('where work came from', () => {
  it('matches the same repository across Claude Code, git and Aider', () => {
    const home = '/Users/ana';
    const claude = workspaceOf('claude-code', '/Users/ana/.claude/projects/-Users-ana-Developer-portal/abc.jsonl#abc', 't', home);
    const git = workspaceOf('git', '/Users/ana/Developer/portal#commit-1', 't', home);
    const aider = workspaceOf('aider', '/Users/ana/Developer/portal/.aider.chat.history.md#x', 't', home);
    expect(claude).toEqual({ key: 'dir:-users-ana-developer-portal', label: 'portal' });
    expect(git?.key).toBe(claude?.key);
    expect(aider?.key).toBe(claude?.key);
    expect(git?.label).toBe('portal');
    expect(workspaceOf('forge', '/x/forge.json#1', 'Opened PR acme/portal#12: Fix', home)).toEqual({ key: 'repo:acme/portal', label: 'acme/portal' });
    expect(workspaceOf('codex', '/Users/ana/.codex/sessions/2027/01/08/x.jsonl#1', 't', home)).toBeNull();
    expect(workspaceOf('calendar-ics', '/x.ics#1', 'Standup', home)).toBeNull();
  });
});

function session(id: string, minute: number, text: string): string {
  const at = (offset: number) => `2027-01-08T${String(9 + Math.floor((minute + offset) / 60)).padStart(2, '0')}:${String((minute + offset) % 60).padStart(2, '0')}:00Z`;
  return [
    JSON.stringify({ type: 'user', sessionId: id, timestamp: at(0), message: { role: 'user', content: text } }),
    JSON.stringify({ type: 'user', sessionId: id, timestamp: at(10), message: { role: 'user', content: 'and the rest' } }),
  ].join('\n') + '\n';
}

describe('rules from repeated corrections', () => {
  it('offers a rule after three moves to the same project, then places new work by itself', () => {
    const root = tempDir();
    const folder = join(root, 'projects', '-work-portal');
    const service = makeService('2027-01-11T07:55:00.000Z', join(root, 'daydiff.sqlite'));
    try {
      service.initProfile({ id: 'work', timezone: 'UTC', locale: 'en', authorizedRoots: [root] });
      const project = service.createProject('work', { name: 'Customer Portal' });
      for (const [index, text] of ['Fix the login page', 'Add form validation', 'Tidy the styles'].entries()) {
        writeFile(join(folder, `s${index}.jsonl`), session(`s${index}`, index * 30, text));
      }
      service.import('work', 'claude-code', join(root, 'projects'), { consent: true });
      const activities = service.repo.listActivities('work');
      expect(activities).toHaveLength(3);
      const rules = new WorkRules(service.repo);

      service.updateActivity('work', activities[0]!.id, { projectId: project.id });
      service.updateActivity('work', activities[1]!.id, { projectId: project.id });
      expect(rules.suggestions('work')).toEqual([]);
      expect(service.state('work', { date: '2027-01-08' }).needs.some((need) => need.kind === 'rule')).toBe(false);

      service.updateActivity('work', activities[2]!.id, { projectId: project.id });
      const need = service.state('work', { date: '2027-01-08' }).needs.find((item) => item.kind === 'rule');
      expect(need?.rule).toMatchObject({ projectId: project.id, project: 'Customer Portal', count: 3 });

      const { applied } = rules.create('work', { workspace: need!.rule!.workspace, label: need!.rule!.label, projectId: project.id });
      expect(applied).toBe(0);
      expect(service.state('work', { date: '2027-01-08' }).needs.some((item) => item.kind === 'rule')).toBe(false);

      writeFile(join(folder, 's9.jsonl'), session('s9', 200, 'Ship the portal release'));
      service.import('work', 'claude-code', join(root, 'projects'), { consent: true });
      const shipped = service.repo.listActivities('work').find((activity) => activity.title.startsWith('Ship'));
      expect(shipped).toMatchObject({ projectId: project.id, project: 'Customer Portal' });

      // Work from another folder is left alone.
      writeFile(join(root, 'projects', '-other', 'o.jsonl'), session('o', 300, 'Other thing'));
      service.import('work', 'claude-code', join(root, 'projects'), { consent: true });
      expect(service.repo.listActivities('work').find((activity) => activity.title.startsWith('Other'))?.projectId ?? null).toBeNull();

      rules.remove('work', rules.list('work')[0]!.id);
      expect(rules.list('work')).toEqual([]);
    } finally { service.close(); }
  });
});
