import { execFile } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppleCalendarStatus } from '../contracts.js';
import type { DaydiffService } from '../app/service.js';
import { dataDirectory } from '../app/data-dir.js';

/**
 * Apple Calendar on macOS. A small EventKit helper (native/macos/DaydiffCalendar.swift) writes the
 * Mac's events to a private .ics file, which the calendar-ics reader then imports. macOS asks the
 * person once before any calendar is read; Daydiff never changes a calendar.
 */

export type HelperRunner = (helper: string, args: string[]) => Promise<string>;

const HELPER_NAME = 'daydiff-calendar';

/** Where the helper is: an explicit path, the packaged app's resources, or a local build. */
export function findCalendarHelper(explicit?: string | null): string | null {
  if (process.platform !== 'darwin' && !explicit) return null;
  const here = dirname(fileURLToPath(import.meta.url));
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    explicit,
    process.env.DAYDIFF_CALENDAR_HELPER,
    resources ? join(resources, HELPER_NAME) : null,
    // src/integrations or dist/node/integrations, up to the repository's build folder.
    join(here, '..', '..', 'build', 'native', HELPER_NAME),
    join(here, '..', '..', '..', 'build', 'native', HELPER_NAME),
  ];
  return candidates.find((candidate): candidate is string => Boolean(candidate && existsSync(candidate))) ?? null;
}

/** The helper waits while macOS shows its permission prompt, so this allows a couple of minutes. */
export const runHelper: HelperRunner = (helper, args) => new Promise((resolve, reject) => {
  execFile(helper, args, { timeout: 120_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) {
      const code = typeof error.code === 'number' ? error.code : null;
      const message = String(stderr).trim().split('\n')[0] || error.message;
      reject(Object.assign(new Error(message), { exitCode: code }));
    } else resolve(String(stdout));
  });
});

type Access = AppleCalendarStatus['access'];

function accessOf(value: unknown): Access {
  const known: Access[] = ['not-determined', 'restricted', 'denied', 'write-only', 'full-access'];
  return known.includes(value as Access) ? value as Access : 'unknown';
}

export class AppleCalendar {
  constructor(
    private readonly service: DaydiffService,
    private readonly helper: string | null = findCalendarHelper(),
    private readonly run: HelperRunner = runHelper,
  ) {}

  private file(profileId: string): string {
    return join(dataDirectory(this.service.dbPath, 'calendars'), `apple-${profileId.replace(/[^a-z0-9_-]/gi, '_')}.ics`);
  }

  private source(profileId: string) {
    const locator = this.file(profileId);
    return this.service.repo.listSources(profileId).find((source) => source.type === 'calendar-ics' && source.locator === locator) ?? null;
  }

  /** Whether the helper exists and what macOS allows. Asking for status never shows a prompt. */
  async status(profileId: string): Promise<AppleCalendarStatus> {
    this.service.repo.requireProfile(profileId);
    const source = this.source(profileId);
    const base = {
      connected: Boolean(source?.enabled), sourceId: source?.id ?? null,
      records: source?.coverage.records ?? 0, lastError: source?.lastError ?? null,
    };
    if (!this.helper) return { available: false, access: 'unknown', ...base };
    try {
      const parsed = JSON.parse(await this.run(this.helper, ['status'])) as { status?: unknown };
      return { available: true, access: accessOf(parsed.status), ...base };
    } catch {
      return { available: false, access: 'unknown', ...base };
    }
  }

  private async sync(profileId: string): Promise<number> {
    if (!this.helper) throw new Error('Apple Calendar is only available in the Mac app');
    const locator = this.file(profileId);
    await this.run(this.helper, ['export', '--out', locator, '--days-back', '120', '--days-ahead', '14']);
    const profile = this.service.repo.requireProfile(profileId);
    const directory = dataDirectory(this.service.dbPath, 'calendars');
    if (!profile.authorizedRoots.includes(directory)) this.service.repo.updateProfile(profileId, { authorizedRoots: [...profile.authorizedRoots, directory] });
    const existing = this.source(profileId);
    if (existing && !existing.enabled) this.service.repo.updateSource(existing.id, { enabled: true });
    return this.service.import(profileId, 'calendar-ics', locator, { consent: true }).imported;
  }

  /** Reads the Mac's calendars for the first time; macOS asks for permission here. */
  async connect(profileId: string): Promise<{ imported: number }> {
    return { imported: await this.sync(profileId) };
  }

  /** Stops reading and deletes the exported copy; meetings already imported stay. */
  disconnect(profileId: string): void {
    const source = this.source(profileId);
    if (source) this.service.repo.updateSource(source.id, { enabled: false });
    rmSync(this.file(profileId), { force: true });
  }

  async refresh(profileId: string): Promise<{ imported: number; failed: number }> {
    const source = this.source(profileId);
    if (!source?.enabled || !this.helper) return { imported: 0, failed: 0 };
    try {
      return { imported: await this.sync(profileId), failed: 0 };
    } catch (error) {
      this.service.repo.updateSource(source.id, { lastError: error instanceof Error ? error.message : 'Could not be read' });
      return { imported: 0, failed: 1 };
    }
  }
}
