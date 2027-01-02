import { readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { DetectedProvider, DetectedSession, Locale, ProviderId, QuickSetupResult, SetupDetection, SetupSessionsResponse, SourceType } from '../contracts.js';
import { AGENT_TASK_MARKER } from '../integrations/agent-runner.js';
import { isValidTimezone } from '../settings/global.js';
import { getAdapter } from '../sources/registry.js';
import { workspaceOf } from './rules.js';
import type { DaydiffService } from './service.js';

const SESSION_FILE = /\.(jsonl|json|md)$/i;
const MAX_FILES = 4000;
const MAX_DEPTH = 6;

/** Counts recently changed session files under a directory, without reading them. */
export function countRecentFiles(root: string, sinceMs: number): number {
  let count = 0;
  let seen = 0;
  const walk = (directory: string, depth: number): void => {
    if (depth > MAX_DEPTH || seen >= MAX_FILES) return;
    let entries: import('node:fs').Dirent[];
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (seen >= MAX_FILES) return;
      if (entry.name.startsWith('.') && depth > 0) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) { walk(path, depth + 1); continue; }
      if (!entry.isFile() || !SESSION_FILE.test(entry.name)) continue;
      seen += 1;
      try { if (statSync(path).mtimeMs >= sinceMs) count += 1; } catch { /* unreadable file */ }
    }
  };
  try {
    if (statSync(root).isFile()) return statSync(root).mtimeMs >= sinceMs ? 1 : 0;
  } catch { return 0; }
  walk(root, 0);
  return count;
}

function recentSessions(type: SourceType | null, path: string, since: number): number {
  const adapter = type ? getAdapter(type) : null;
  return adapter?.countRecent ? adapter.countRecent(path, since) : countRecentFiles(path, since);
}

/** The system timezone of the machine Daydiff runs on. */
export function systemTimezone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && isValidTimezone(zone) ? zone : 'UTC';
}

/** What a first run would use, without reading any session content. */
export function detectSetup(service: DaydiffService, now: string): SetupDetection {
  const since = new Date(now).getTime() - 7 * 24 * 3600 * 1000;
  const providers: DetectedProvider[] = [];
  for (const provider of service.providerCatalog().providers) {
    if (provider.reader.status !== 'local-adapter') continue;
    const candidate = provider.candidates.find((item) => item.available);
    if (!candidate) continue;
    providers.push({ id: provider.id, label: provider.label, brandIconKey: provider.brandIconKey, sessionsLastWeek: recentSessions(provider.reader.sourceType, candidate.path, since) });
  }
  return { timezone: systemTimezone(), providers };
}

const MAX_LISTED_SESSIONS = 200;

/** The last part of a session's working folder, the name people know their project by. */
function folderName(cwd: unknown): string | null {
  if (typeof cwd !== 'string' || !cwd.trim()) return null;
  return basename(cwd.replace(/[\\/]+$/, '')) || null;
}

/**
 * The sessions behind a provider's "N sessions last week", for the person to look through before
 * they start. Reads the history on request, keeps nothing and never leaves this computer.
 */
export function listRecentSessions(service: DaydiffService, providerId: ProviderId, now: string): SetupSessionsResponse {
  const since = new Date(now).getTime() - 7 * 24 * 3600 * 1000;
  const provider = service.providerCatalog().providers.find((item) => item.id === providerId);
  const candidate = provider?.candidates.find((item) => item.available);
  const type = provider?.reader.sourceType ?? null;
  const adapter = type ? getAdapter(type) : null;
  if (!provider || !candidate || !adapter || provider.reader.status !== 'local-adapter') return { providerId, sessions: [], total: 0 };
  const { records } = adapter.readSince(candidate.path, { timezone: systemTimezone() });
  const sessions: DetectedSession[] = records
    .filter((record) => new Date(record.endTimestamp ?? record.timestamp).getTime() >= since)
    .filter((record) => !record.parts?.find((part) => part.actor === 'human')?.text.startsWith(AGENT_TASK_MARKER))
    .map((record) => ({
      id: record.nativeId,
      title: record.title,
      startedAt: record.timestamp,
      endedAt: record.endTimestamp ?? record.timestamp,
      messages: record.parts?.length ?? Number(record.metadata?.eventCount ?? 0),
      workspace: folderName(record.metadata?.cwd) ?? workspaceOf(type ?? undefined, record.locator, record.title)?.label ?? null,
    }))
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  return { providerId, sessions: sessions.slice(0, MAX_LISTED_SESSIONS), total: sessions.length };
}

/**
 * First run without questions: a work profile in the system timezone, Monday to Friday, reading
 * the agent histories the user just agreed to. Optional features stay off unless asked for.
 */
export function quickSetup(service: DaydiffService, input: {
  timezone?: string; locale?: Locale; providerIds: ProviderId[]; financeEnabled?: boolean; suggestionsEnabled?: boolean;
}): Omit<QuickSetupResult, 'schemaVersion'> {
  const existing = new Set(service.repo.listProfiles().map((profile) => profile.id));
  let profileId = 'work';
  for (let index = 2; existing.has(profileId); index += 1) profileId = `work-${index}`;
  const timezone = input.timezone && isValidTimezone(input.timezone) ? input.timezone : systemTimezone();
  service.initProfile({
    id: profileId, name: input.locale === 'ro' ? 'Muncă' : 'Work', kind: 'work', workMode: 'company_employee',
    locale: input.locale ?? 'en', timezone, workingDays: [1, 2, 3, 4, 5],
  });
  service.repo.updateGlobalSettings({
    timezone,
    preferences: { financeEnabled: input.financeEnabled === true, suggestionsEnabled: input.suggestionsEnabled === true },
  });
  const imported: QuickSetupResult['imported'] = [];
  for (const providerId of input.providerIds) {
    try {
      const result = service.importProvider(profileId, providerId, { consent: true });
      imported.push({ providerId, records: result.imported ?? 0 });
    } catch (error) {
      imported.push({ providerId, records: 0, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { profileId, imported };
}
