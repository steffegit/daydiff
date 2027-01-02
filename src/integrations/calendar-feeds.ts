import { rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dataDirectory } from '../app/data-dir.js';
import type { CalendarFeed, ImportResult } from '../contracts.js';
import type { DaydiffService } from '../app/service.js';
import { stableId } from '../util/id.js';

/**
 * A calendar's secret address (Google "Secret address in iCal format", Outlook "Publish calendar",
 * iCloud public calendar, Fastmail, Proton). Daydiff downloads it to a file next to its database and
 * reads that file like any other calendar. The address is a password: it is stored locally and only
 * shown masked.
 */

const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

interface FeedRow {
  id: string; profile_id: string; name: string; url: string; cache_path: string;
  created_at: string; fetched_at: string | null; last_error: string | null;
}

/** Accepts https and webcal addresses, and http only on this computer (for tests and local servers). */
export function normalizeFeedUrl(input: string): string {
  const trimmed = input.trim();
  let url: URL;
  try { url = new URL(trimmed.replace(/^webcals?:\/\//i, 'https://')); } catch { throw new Error('Calendar address must be a full https:// or webcal:// link'); }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('Calendar address must use https:// or webcal://');
  if (url.username || url.password) throw new Error('Calendar address must not contain a user name or password');
  return url.toString();
}

/** Shows where a feed points without revealing the secret part. */
export function maskFeedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const tail = (parsed.pathname + parsed.search).replace(/\/+$/, '');
    return `${parsed.host}/…${tail.slice(-4)}`;
  } catch { return '…'; }
}

function toFeed(row: FeedRow, sourceId: string | null): CalendarFeed {
  return {
    id: row.id, profileId: row.profile_id, name: row.name, address: maskFeedUrl(row.url),
    createdAt: row.created_at, fetchedAt: row.fetched_at, lastError: row.last_error, sourceId,
  };
}

async function download(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'text/calendar, */*;q=0.5', 'User-Agent': 'Daydiff calendar reader' } });
    if (!response.ok) throw new Error(`The calendar address answered ${response.status}${response.status === 404 || response.status === 401 || response.status === 403 ? '; it may have been reset' : ''}`);
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > MAX_BYTES) throw new Error('Calendar is larger than 10 MB');
    const body = await response.text();
    if (body.length > MAX_BYTES) throw new Error('Calendar is larger than 10 MB');
    if (!/BEGIN:VCALENDAR/i.test(body)) throw new Error('The address did not return a calendar (.ics)');
    return body;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The calendar address did not answer within 20 seconds');
    throw error;
  } finally { clearTimeout(timer); }
}

export class CalendarFeeds {
  constructor(private readonly service: DaydiffService) {}

  private rows(profileId: string): FeedRow[] {
    return this.service.db.prepare('SELECT * FROM calendar_feeds WHERE profile_id=? ORDER BY created_at').all(profileId) as FeedRow[];
  }

  private sourceFor(row: FeedRow): string | null {
    return this.service.repo.listSources(row.profile_id).find((source) => source.type === 'calendar-ics' && source.locator === row.cache_path)?.id ?? null;
  }

  list(profileId: string): CalendarFeed[] {
    this.service.repo.requireProfile(profileId);
    return this.rows(profileId).map((row) => toFeed(row, this.sourceFor(row)));
  }

  private authorize(profileId: string, directory: string): void {
    const profile = this.service.repo.requireProfile(profileId);
    if (!profile.authorizedRoots.includes(directory)) {
      this.service.repo.updateProfile(profileId, { authorizedRoots: [...profile.authorizedRoots, directory] });
    }
  }

  private async sync(row: FeedRow): Promise<ImportResult> {
    const now = this.service.repo.clock();
    try {
      const body = await download(row.url);
      writeFileSync(row.cache_path, body, { encoding: 'utf8', mode: 0o600 });
      this.authorize(row.profile_id, dirname(row.cache_path));
      const result = this.service.import(row.profile_id, 'calendar-ics', row.cache_path, { consent: true });
      this.service.db.prepare('UPDATE calendar_feeds SET fetched_at=?, last_error=NULL WHERE id=?').run(now, row.id);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Calendar could not be read';
      this.service.db.prepare('UPDATE calendar_feeds SET last_error=? WHERE id=?').run(message, row.id);
      throw new Error(message);
    }
  }

  /** Adds a calendar address and reads it right away. Nothing is saved if the first read fails. */
  async add(profileId: string, input: { url: string; name?: string }): Promise<{ feed: CalendarFeed; imported: number }> {
    this.service.repo.requireProfile(profileId);
    const url = normalizeFeedUrl(input.url);
    if (this.rows(profileId).some((row) => row.url === url)) throw new Error('This calendar is already added');
    const id = stableId('feed', profileId, url);
    const directory = dataDirectory(this.service.dbPath, 'calendars');
    const row: FeedRow = {
      id, profile_id: profileId, name: input.name?.trim() || new URL(url).hostname.replace(/^www\./, ''), url,
      cache_path: join(directory, `${id}.ics`), created_at: this.service.repo.clock(), fetched_at: null, last_error: null,
    };
    const body = await download(url);
    writeFileSync(row.cache_path, body, { encoding: 'utf8', mode: 0o600 });
    this.authorize(profileId, directory);
    const result = this.service.import(profileId, 'calendar-ics', row.cache_path, { consent: true });
    this.service.db.prepare(`INSERT INTO calendar_feeds (id, profile_id, name, url, cache_path, created_at, fetched_at, last_error)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`).run(row.id, row.profile_id, row.name, row.url, row.cache_path, row.created_at, row.created_at);
    return { feed: toFeed({ ...row, fetched_at: row.created_at }, result.sourceId), imported: result.imported };
  }

  /** Downloads every calendar again. A failing one is recorded on the feed and does not stop the rest. */
  async refresh(profileId: string): Promise<{ feeds: number; imported: number; failed: number }> {
    let imported = 0;
    let failed = 0;
    const rows = this.rows(profileId);
    for (const row of rows) {
      try { imported += (await this.sync(row)).imported; } catch { failed += 1; }
    }
    return { feeds: rows.length, imported, failed };
  }

  /** Forgets the address and the downloaded file. Events already imported stay, like any removed source. */
  remove(profileId: string, feedId: string): void {
    const row = this.rows(profileId).find((item) => item.id === feedId);
    if (!row) throw new Error(`Unknown calendar: ${feedId}`);
    const sourceId = this.sourceFor(row);
    if (sourceId) this.service.repo.updateSource(sourceId, { enabled: false });
    this.service.db.prepare('DELETE FROM calendar_feeds WHERE id=?').run(feedId);
    rmSync(row.cache_path, { force: true });
  }
}
