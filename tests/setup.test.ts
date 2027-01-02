import { afterEach, describe, expect, it, vi } from 'vitest';
import { utimesSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_TASK_MARKER } from '../src/integrations/agent-runner.js';
import { countRecentFiles, detectSetup, listRecentSessions, quickSetup, systemTimezone } from '../src/app/setup.js';
import { cleanupTemp, makeService, tempDir, writeFile } from './helpers.js';

afterEach(() => {
  vi.unstubAllEnvs();
  cleanupTemp();
});

function stubHome(home: string): void {
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
}

function claudeSession(sessionId: string, issue: string, title: string, day = '2027-01-08'): string {
  return [
    JSON.stringify({ type: 'user', sessionId, timestamp: `${day}T09:00:00+02:00`, message: { role: 'user', content: `${title} ${issue}` } }),
    JSON.stringify({ type: 'assistant', sessionId, timestamp: `${day}T09:05:00+02:00`, message: { role: 'assistant', content: `Worked on ${issue}.` } }),
  ].join('\n') + '\n';
}

describe('zero-question setup', () => {
  it('counts session files changed in the last week without reading them', () => {
    const root = tempDir();
    writeFile(join(root, 'a', 'one.jsonl'), '{}');
    writeFile(join(root, 'a', 'two.jsonl'), '{}');
    const old = writeFile(join(root, 'b', 'old.jsonl'), '{}');
    writeFile(join(root, 'b', 'notes.txt'), 'not a session');
    const monthAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    utimesSync(old, monthAgo, monthAgo);
    expect(countRecentFiles(root, Date.now() - 7 * 24 * 3600 * 1000)).toBe(2);
    expect(countRecentFiles(join(root, 'missing'), 0)).toBe(0);
  });

  it('finds local agent histories and uses the system timezone', () => {
    const home = tempDir();
    stubHome(home);
    writeFile(join(home, '.claude', 'projects', 'app', 'session-a.jsonl'), claudeSession('a', 'APP-42', 'Portal rules'));
    writeFile(join(home, '.claude', 'projects', 'app', 'session-b.jsonl'), claudeSession('b', 'APP-43', 'Portal tests'));
    const service = makeService();
    try {
      const detection = detectSetup(service, new Date().toISOString());
      expect(detection.timezone).toBe(systemTimezone());
      const claude = detection.providers.find((provider) => provider.id === 'claude-code');
      expect(claude).toMatchObject({ label: 'Claude Code', sessionsLastWeek: 2 });
      expect(detection.providers.every((provider) => provider.sessionsLastWeek >= 0)).toBe(true);
    } finally { service.close(); }
  });

  it('lists last week\'s sessions newest first, without Daydiff\'s own tasks or older ones', () => {
    const home = tempDir();
    stubHome(home);
    const day = (ago: number): string => new Date(Date.now() - ago * 24 * 3600 * 1000).toISOString().slice(0, 10);
    writeFile(join(home, '.claude', 'projects', 'app', 'session-a.jsonl'), claudeSession('a', 'APP-42', 'Portal rules', day(3)));
    writeFile(join(home, '.claude', 'projects', 'app', 'session-b.jsonl'), claudeSession('b', 'APP-43', 'Portal tests', day(1)));
    writeFile(join(home, '.claude', 'projects', 'app', 'session-c.jsonl'), claudeSession('c', 'APP-44', 'Old work', day(20)));
    writeFile(join(home, '.claude', 'projects', 'app', 'session-d.jsonl'), claudeSession('d', 'APP-45', `${AGENT_TASK_MARKER} Suggest titles`, day(1)));
    const service = makeService();
    try {
      const result = listRecentSessions(service, 'claude-code', new Date().toISOString());
      expect(result.total).toBe(2);
      expect(result.sessions.map((session) => session.id)).toEqual(['b', 'a']);
      expect(result.sessions[0]).toMatchObject({ title: 'Portal tests APP-43', messages: 2 });
      expect(listRecentSessions(service, 't3-code', new Date().toISOString())).toEqual({ providerId: 't3-code', sessions: [], total: 0 });
      expect(service.repo.listProfiles()).toEqual([]);
    } finally { service.close(); }
  });

  it('creates a work profile, imports what was found and keeps optional features off', () => {
    const home = tempDir();
    stubHome(home);
    writeFile(join(home, '.claude', 'projects', 'app', 'session-a.jsonl'), claudeSession('a', 'APP-42', 'Portal rules'));
    const service = makeService();
    try {
      const result = quickSetup(service, { timezone: 'Europe/Bucharest', locale: 'en', providerIds: ['claude-code'] });
      expect(result.profileId).toBe('work');
      expect(result.imported).toEqual([{ providerId: 'claude-code', records: expect.any(Number) }]);
      expect(result.imported[0]?.records).toBeGreaterThan(0);
      const profile = service.repo.requireProfile('work');
      expect(profile).toMatchObject({ name: 'Work', kind: 'work', workMode: 'company_employee', timezone: 'Europe/Bucharest', workingDays: [1, 2, 3, 4, 5] });
      const settings = service.settings();
      expect(settings.timezone).toBe('Europe/Bucharest');
      expect(settings.preferences).toMatchObject({ financeEnabled: false, suggestionsEnabled: false });

      // A second run never overwrites the first profile.
      expect(quickSetup(service, { providerIds: [], financeEnabled: true }).profileId).toBe('work-2');
      expect(service.settings().preferences.financeEnabled).toBe(true);
    } finally { service.close(); }
  });

  it('reports a provider that fails without stopping setup', () => {
    const home = tempDir();
    stubHome(home);
    const service = makeService();
    try {
      const result = quickSetup(service, { providerIds: ['t3-code'] });
      expect(result.profileId).toBe('work');
      expect(result.imported[0]).toMatchObject({ providerId: 't3-code', records: 0, error: expect.any(String) });
    } finally { service.close(); }
  });

  it('picks up new sessions from connected sources on refresh', () => {
    const home = tempDir();
    stubHome(home);
    writeFile(join(home, '.claude', 'projects', 'app', 'session-a.jsonl'), claudeSession('a', 'APP-42', 'Portal rules'));
    const service = makeService();
    try {
      quickSetup(service, { providerIds: ['claude-code'] });
      const before = service.repo.listEvidence('work').length;
      expect(service.refreshSources('work')).toMatchObject({ sources: 1, imported: 0, failed: 0 });
      writeFile(join(home, '.claude', 'projects', 'app', 'session-c.jsonl'), claudeSession('c', 'OPS-17', 'Deploy checks', '2027-01-09'));
      const refreshed = service.refreshSources('work');
      expect(refreshed.imported).toBeGreaterThan(0);
      expect(service.repo.listEvidence('work').length).toBeGreaterThan(before);
    } finally { service.close(); }
  });
});
