import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { startServer } from '../src/web/server.js';
import { cleanupTemp, createWorkProfile, makeService, NOW, tempDir, writeFile, WORK_DATE } from './helpers.js';
import { translate } from '../src/web/i18n.js';
import {
  filterSettingsSections,
  nextSettingsSectionId,
  SETTINGS_SECTIONS,
  timezoneOptions,
} from '../src/web/settings/settingsLogic.js';

afterEach(cleanupTemp);

describe('global settings API', () => {
  it('persists non-secret defaults, preserves profile isolation, and rejects secrets and invalid values', async () => {
    const root = tempDir();
    const dbPath = join(root, 'settings.sqlite');
    const webRoot = tempDir('daydiff-web-');
    writeFile(join(webRoot, 'index.html'), '<!doctype html><title>Daydiff test</title>');
    const service = makeService(NOW, dbPath);
    createWorkProfile(service, root);
    service.initProfile({ id: 'personal', kind: 'personal', timezone: 'Europe/Bucharest', locale: 'en', authorizedRoots: [root] });
    const running = await startServer({ service, profileId: 'work', port: 0, token: 'test-session-token', webRoot });
    const base = `http://127.0.0.1:${running.port}`;
    const headers = { 'X-Daydiff-Token': 'test-session-token', 'Content-Type': 'application/json' };
    try {
      const initial = await fetch(`${base}/api/settings`, { headers });
      expect(initial.status).toBe(200);
      expect(await initial.json()).toMatchObject({
        schemaVersion: '1.0.0', locale: 'en', theme: 'dark', timezone: null,
        retention: { cutoff: null }, providerDefaults: {}, clientDefaults: {},
      });

      const patched = await fetch(`${base}/api/settings`, {
        method: 'PATCH', headers,
        body: JSON.stringify({
          locale: 'ro',
          theme: 'light',
          timezone: 'Europe/Bucharest',
          retention: { cutoff: '2026-02-01T00:00:00.000Z' },
          providerDefaults: { defaultProvider: 'claude-code', model: 'sonnet' },
          clientDefaults: { defaultClient: 'Northwind', billable: true },
        }),
      });
      expect(patched.status).toBe(200);
      const patchedBody = await patched.json() as Record<string, unknown>;
      expect(patchedBody).toMatchObject({
        schemaVersion: '1.0.0', locale: 'ro', theme: 'light', timezone: 'Europe/Bucharest',
        retention: { cutoff: '2026-02-01T00:00:00.000Z' },
        providerDefaults: { defaultProvider: 'claude-code', model: 'sonnet' },
        clientDefaults: { defaultClient: 'Northwind', billable: true },
        updatedAt: NOW,
      });

      const invalidTheme = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body: JSON.stringify({ theme: 'neon' }) });
      expect(invalidTheme.status).toBe(400);
      const invalidTimezone = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body: JSON.stringify({ timezone: 'Mars/Olympus' }) });
      expect(invalidTimezone.status).toBe(400);
      const unknownField = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body: JSON.stringify({ nope: true }) });
      expect(unknownField.status).toBe(400);
      const secretKey = await fetch(`${base}/api/settings`, {
        method: 'PATCH', headers, body: JSON.stringify({ providerDefaults: { apiKey: 'abc' } }),
      });
      expect(secretKey.status).toBe(400);
      const nestedSecret = await fetch(`${base}/api/settings`, {
        method: 'PATCH', headers, body: JSON.stringify({ clientDefaults: { jira: { token: 'abc' } } }),
      });
      expect(nestedSecret.status).toBe(400);
      const secretValue = await fetch(`${base}/api/settings`, {
        method: 'PATCH', headers, body: JSON.stringify({ providerDefaults: { note: 'sk-abcdefghijklmnop' } }),
      });
      expect(secretValue.status).toBe(400);

      const stillPatched = await fetch(`${base}/api/settings`, { headers });
      expect(await stillPatched.json()).toMatchObject({
        locale: 'ro', theme: 'light', timezone: 'Europe/Bucharest',
        providerDefaults: { defaultProvider: 'claude-code', model: 'sonnet' },
      });

      // Updating one profile's timezone does not leak into another profile.
      const profilePatch = await fetch(`${base}/api/profile/work`, {
        method: 'PATCH', headers, body: JSON.stringify({ timezone: 'Europe/London' }),
      });
      expect(profilePatch.status).toBe(200);
      expect(await profilePatch.json()).toMatchObject({ id: 'work', timezone: 'Europe/London' });
      const state = await fetch(`${base}/api/state?profileId=work&date=${WORK_DATE}`, { headers });
      expect(state.status).toBe(200);
      expect(await state.json()).toMatchObject({ profile: { id: 'work', timezone: 'Europe/London' } });
      const personalState = await fetch(`${base}/api/state?profileId=personal&date=${WORK_DATE}`, { headers });
      expect(await personalState.json()).toMatchObject({ profile: { id: 'personal', timezone: 'Europe/Bucharest' } });

      const invalidProfileTimezone = await fetch(`${base}/api/profile/work`, {
        method: 'PATCH', headers, body: JSON.stringify({ timezone: 'Not/AZone' }),
      });
      expect(invalidProfileTimezone.status).toBe(400);
    } finally {
      await running.close();
      service.close();
    }

    // Reopening the same database keeps the global defaults persisted.
    const reopened = makeService(NOW, dbPath);
    try {
      expect(reopened.settings()).toMatchObject({
        locale: 'ro', theme: 'light', timezone: 'Europe/Bucharest',
        retention: { cutoff: '2026-02-01T00:00:00.000Z' },
        providerDefaults: { defaultProvider: 'claude-code', model: 'sonnet' },
        clientDefaults: { defaultClient: 'Northwind', billable: true },
      });
    } finally {
      reopened.close();
    }
  });
});

describe('settings navigation and localization', () => {
  it('lists every settings section with EN and RO labels and searches by label and keyword', () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id);
    expect(ids).toEqual(['general', 'providers', 'clients', 'sources', 'policy', 'jira', 'retention', 'advanced']);
    for (const section of SETTINGS_SECTIONS) {
      expect(translate('en', section.labelKey)).toBeTruthy();
      expect(translate('ro', section.labelKey)).toBeTruthy();
      expect(translate('en', section.descriptionKey)).toBeTruthy();
      expect(translate('ro', section.descriptionKey)).toBeTruthy();
    }
    const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate('en', key, vars);
    expect(filterSettingsSections('jira', t).map((section) => section.id)).toEqual(['jira']);
    expect(filterSettingsSections('time zone', t).map((section) => section.id)).toEqual(['general']);
    expect(filterSettingsSections('sqlite', t).map((section) => section.id)).toEqual(['retention', 'advanced']);
    expect(filterSettingsSections('nothing-matches-this', t)).toEqual([]);
    expect(filterSettingsSections('', t)).toHaveLength(SETTINGS_SECTIONS.length);

    const tRo = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate('ro', key, vars);
    expect(filterSettingsSections('furnizori', tRo).map((section) => section.id)).toEqual(['providers']);
    expect(filterSettingsSections('fus orar', tRo).map((section) => section.id)).toEqual(['general']);
  });

  it('moves between sections with arrow, Home and End keys', () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id);
    expect(nextSettingsSectionId('general', 'ArrowDown')).toBe('providers');
    expect(nextSettingsSectionId('providers', 'ArrowUp')).toBe('general');
    expect(nextSettingsSectionId('providers', 'End')).toBe('advanced');
    expect(nextSettingsSectionId('providers', 'Home')).toBe('general');
    expect(nextSettingsSectionId('advanced', 'ArrowDown')).toBe('advanced');
    expect(nextSettingsSectionId('general', 'ArrowUp')).toBe('general');
    expect(nextSettingsSectionId('general', 'a')).toBeNull();
    const filtered = SETTINGS_SECTIONS.filter((section) => section.id === 'jira' || section.id === 'policy');
    expect(nextSettingsSectionId('policy', 'ArrowDown', filtered)).toBe('jira');
    expect(ids).toHaveLength(8);
  });

  it('includes the current timezone even when Intl does not enumerate it', () => {
    const zones = timezoneOptions('Custom/Zone');
    expect(zones).toContain('Custom/Zone');
    expect(zones).toContain('Europe/Bucharest');
  });
});
