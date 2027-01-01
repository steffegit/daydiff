import {
  SCHEMA_VERSION,
  type Activity, type ActivityStatus, type Allocation, type Audience, type Billability, type Evidence,
  type GlobalSettings, type ImportResult, type ListResponse, type Locale, type OutputFormat, type Profile, type ProfileKind,
  type ReportResult, type ReviewState, type Source, type SourceType, type TimeEntry, type TimeSummary,
  type WorklogDraft,
} from '../contracts.js';
import { openDatabase, type Sqlite } from '../db/database.js';
import { compactDatabase, databaseStorageStats, optimizeDatabase, type StorageStats } from '../db/storage.js';
import { importSource, previewSource, resolveEvidenceFromSource } from '../index/importer.js';
import { emptyCoverage, Repository } from '../index/repository.js';
import { importIssueCatalog } from '../issues/catalog.js';
import { validatePolicy } from '../allocation/policy.js';
import { listAllocationsDetailed, splitAllocation, syncAllocations, type AllocationLine } from '../allocation/service.js';
import { buildWorklogDrafts, finalizeDaily, generateReport, selectionActivities } from '../reports/service.js';
import { summarizeTime } from '../time/engine.js';
import { getAdapter } from '../sources/registry.js';
import { addDays, dayWindow, inHalfOpenRange, localDate, previousWorkingDay, suggestedDailyWindow, zonedDateTimeToUtc } from '../util/time.js';
import { stableId } from '../util/id.js';
import { redactExcerpt, redactText } from '../util/redact.js';

export interface ServiceOptions { clock?: () => string; dbPath?: string }

export interface StateOptions {
  start?: string; end?: string; date?: string; selectionId?: string; now?: string;
}

function selectedEvidenceIds(selectionIds: string[]): string[] { return [...new Set(selectionIds)].sort(); }

export class DaydiffService {
  readonly repo: Repository;
  readonly db: Sqlite;
  readonly ownsDb: boolean;
  readonly dbPath: string | null;

  constructor(options: ServiceOptions & { db?: Sqlite } = {}) {
    if (options.db) {
      this.db = options.db; this.ownsDb = false; this.dbPath = options.dbPath && options.dbPath !== ':memory:' ? options.dbPath : null;
    } else {
      const path = options.dbPath ?? ':memory:';
      this.db = openDatabase(path); this.ownsDb = true; this.dbPath = path === ':memory:' ? null : path;
    }
    this.repo = new Repository(this.db, options.clock);
  }

  close(): void {
    if (!this.ownsDb) return;
    optimizeDatabase(this.db);
    this.db.close();
  }

  storageStats(): StorageStats { return databaseStorageStats(this.db, this.dbPath); }
  compactStorage(vacuum = false): ReturnType<typeof compactDatabase> { return compactDatabase(this.db, this.dbPath, { vacuum }); }

  settings(): GlobalSettings { return this.repo.getGlobalSettings(); }
  updateSettings(patch: unknown): GlobalSettings { return this.repo.updateGlobalSettings(patch); }

  initProfile(input: {
    id: string; name?: string; kind?: ProfileKind; locale?: Locale; timezone: string;
    workingDays?: number[]; holidays?: string[]; authorizedRoots?: string[]; exclusions?: string[];
    clientBoundary?: string | null; noDiacritics?: boolean;
  }): Profile { return this.repo.createProfile(input); }

  discoverSources(profileId: string): Array<{ type: SourceType; locator: string; available: boolean; summary: string; wouldAccess: string[] }> {
    const profile = this.repo.requireProfile(profileId);
    const home = process.env.HOME ?? '';
    const candidates: Array<{ type: SourceType; locator: string }> = [
      { type: 'claude-code', locator: `${home}/.claude/projects` },
      { type: 'codex', locator: `${home}/.codex/sessions` },
    ];
    return candidates.map((candidate) => {
      const adapter = getAdapter(candidate.type);
      try {
        const preview = adapter.preview(candidate.locator, { timezone: profile.timezone });
        return { ...candidate, available: preview.available, summary: preview.summary, wouldAccess: preview.wouldAccess };
      } catch {
        return { ...candidate, available: false, summary: 'Location is unavailable; enabling requires explicit consent and a readable root.', wouldAccess: [candidate.locator] };
      }
    });
  }

  previewImport(profileId: string, type: SourceType, locator: string): { available: boolean; summary: string; wouldAccess: string[] } {
    return previewSource(this.repo.requireProfile(profileId), type, locator);
  }

  import(profileId: string, type: SourceType, locator: string, options: { consent: boolean; hidden?: boolean }): ImportResult {
    const profile = this.repo.requireProfile(profileId);
    const result = importSource(this.repo, profile, type, locator, options);
    this.recomputeOverlaps(profileId);
    syncAllocations(this.repo, profileId);
    return result;
  }

  importIssues(profileId: string, path: string): { imported: number; warnings: string[] } {
    this.repo.requireProfile(profileId);
    return importIssueCatalog(this.repo, profileId, path);
  }

  importPolicy(profileId: string, input: unknown): { policyVersion: string; allocations: Allocation[] } {
    const profile = this.repo.requireProfile(profileId);
    const document = validatePolicy(input);
    this.repo.savePolicy(profile.id, document);
    const allocations = syncAllocations(this.repo, profile.id);
    return { policyVersion: document.version, allocations };
  }

  removePolicy(profileId: string, version: string): void {
    this.repo.requireProfile(profileId);
    this.repo.db.prepare('DELETE FROM policies WHERE profile_id=? AND version=?').run(profileId, version);
    this.repo.markReportsStale(profileId);
    syncAllocations(this.repo, profileId);
  }

  addManualActivity(profileId: string, input: {
    title: string; status?: ActivityStatus; project?: string | null; client?: string | null; issue?: string | null;
    context?: string | null; blocker?: string | null; workDate?: string; confirmedSeconds?: number | null; billability?: Billability;
  }): Activity {
    const profile = this.repo.requireProfile(profileId);
    const title = input.title.trim();
    if (!title) throw new Error('Activity title is required');
    const activity = this.repo.createActivity({
      profileId: profile.id, title, status: input.status ?? 'unknown', project: input.project || null,
      client: input.client || null, issue: input.issue || null, context: input.context || null,
      blocker: input.blocker || null, confidenceReason: 'Manually added by the user',
      stableKey: `manual:${title}:${this.repo.clock()}`,
    });
    const workDate = input.workDate ?? localDate(this.repo.clock(), profile.timezone);
    const timestamp = zonedDateTimeToUtc(workDate, profile.timezone, '12:00:00');
    const source = this.repo.upsertSource({ profileId, type: 'manual', locator: 'manual-entry', parserVersion: 'manual-1.0' });
    const evidence = this.repo.upsertEvidence({
      profileId, sourceId: source.id, nativeId: activity.id, timestamp, endTimestamp: null,
      actor: 'local-user', locator: `manual://${activity.id}`, digest: stableId('manual', activity.id, title, workDate),
      excerpt: redactExcerpt(input.context || title), evidenceType: 'manual', title,
      project: input.project || null, issue: input.issue || null,
      metadata: { parts: [{ id: 'manual', timestamp, actor: 'human', text: redactText(input.context || title) }] },
    }).evidence;
    this.repo.linkEvidence(activity.id, evidence.id);
    this.repo.db.prepare('UPDATE activities SET revision=revision+1,updated_at=? WHERE id=?').run(this.repo.clock(), activity.id);
    if (input.confirmedSeconds !== undefined && input.confirmedSeconds !== null) {
      this.confirmTime(profileId, activity.id, {
        workDate, confirmedSeconds: input.confirmedSeconds, billability: input.billability ?? 'UNDECIDED', origin: 'user',
      });
    }
    this.repo.audit(profileId, 'activity', activity.id, 'created', null, activity, 'Manual activity added');
    return this.repo.requireActivity(activity.id);
  }

  confirmTime(profileId: string, activityId: string, input: {
    entryId?: string; workDate?: string; confirmedSeconds: number; startAt?: string | null;
    billability?: Billability; origin?: TimeEntry['origin'];
  }): TimeEntry {
    const profile = this.repo.requireProfile(profileId);
    const activity = this.repo.requireActivity(activityId);
    if (activity.profileId !== profileId) throw new Error('Cross-profile time edit rejected');
    if (!Number.isInteger(input.confirmedSeconds) || input.confirmedSeconds < 0) throw new Error('Confirmed seconds must be a non-negative whole number');
    const existing = input.entryId ? activity.timeEntries.find((entry) => entry.id === input.entryId) : activity.timeEntries.find((entry) => entry.confirmedSeconds === null);
    const workDate = input.workDate ?? existing?.workDate ?? localDate(this.repo.clock(), profile.timezone);
    const startAt = input.startAt ?? null;
    const endAt = startAt ? new Date(new Date(startAt).getTime() + input.confirmedSeconds * 1000).toISOString() : null;
    let entry: TimeEntry;
    if (existing) {
      entry = this.repo.updateTimeEntry(existing.id, {
        workDate, startAt, endAt, confirmedSeconds: input.confirmedSeconds,
        billability: input.billability ?? existing.billability, overlapState: startAt ? 'NONE' : 'UNKNOWN',
      });
    } else {
      entry = this.repo.addTimeEntry({
        activityId, workDate, startAt, endAt, confirmedSeconds: input.confirmedSeconds,
        origin: input.origin ?? 'user', billability: input.billability ?? 'UNDECIDED',
        stableKey: `confirm:${activityId}:${workDate}:${this.repo.clock()}`,
      });
    }
    this.recomputeOverlaps(profileId);
    syncAllocations(this.repo, profileId);
    return this.repo.requireTimeEntry(entry.id);
  }

  recomputeOverlaps(profileId: string): void {
    const confirmed = this.repo.listActivities(profileId).flatMap((activity) => activity.timeEntries)
      .filter((entry) => entry.confirmedSeconds !== null && entry.confirmedSeconds > 0);
    const timed = confirmed.filter((entry) => entry.startAt && entry.endAt);
    for (const entry of confirmed) {
      let state: TimeEntry['overlapState'] = 'UNKNOWN';
      if (entry.startAt && entry.endAt) {
        const start = new Date(entry.startAt).getTime();
        const end = new Date(entry.endAt).getTime();
        state = timed.some((other) => other.id !== entry.id
          && Math.min(end, new Date(other.endAt ?? 0).getTime()) > Math.max(start, new Date(other.startAt ?? 0).getTime()))
          ? 'UNRESOLVED' : 'NONE';
      }
      if (entry.overlapState !== state) {
        this.repo.db.prepare('UPDATE time_entries SET overlap_state=?,updated_at=? WHERE id=?').run(state, this.repo.clock(), entry.id);
      }
    }
  }

  updateActivity(profileId: string, activityId: string, changes: Record<string, unknown>): Activity {
    const activity = this.repo.requireActivity(activityId);
    if (activity.profileId !== profileId) throw new Error('Cross-profile activity edit rejected');
    const allowed = ['title', 'titleRo', 'status', 'project', 'client', 'issue', 'private', 'context', 'contextRo', 'blocker', 'blockerRo', 'excluded'];
    const clean: Record<string, unknown> = {};
    for (const key of allowed) if (key in changes) clean[key] = changes[key];
    if (typeof clean.title === 'string' && !clean.title.trim()) throw new Error('Activity title cannot be empty');
    const updated = this.repo.updateActivity(activityId, clean);
    this.recomputeOverlaps(profileId);
    syncAllocations(this.repo, profileId);
    return updated;
  }

  splitActivity(profileId: string, activityId: string, evidenceIds: string[], title: string): Activity {
    const activity = this.repo.requireActivity(activityId);
    if (activity.profileId !== profileId) throw new Error('Cross-profile split rejected');
    return this.repo.splitActivity(activityId, evidenceIds, title.trim() || `${activity.title} (split)`);
  }

  splitActivityParts(profileId: string, activityId: string, partIds: string[], title: string): Activity {
    const activity = this.repo.requireActivity(activityId);
    if (activity.profileId !== profileId) throw new Error('Cross-profile split rejected');
    const created = this.repo.splitActivityParts(activityId, partIds, title.trim() || `${activity.title} (split)`);
    this.recomputeOverlaps(profileId);
    syncAllocations(this.repo, profileId);
    return created;
  }

  mergeActivities(profileId: string, targetId: string, sourceId: string): Activity {
    const target = this.repo.requireActivity(targetId);
    const source = this.repo.requireActivity(sourceId);
    if (target.profileId !== profileId || source.profileId !== profileId) throw new Error('Cross-profile merge rejected');
    return this.repo.mergeActivities(targetId, sourceId);
  }

  deleteEvidence(profileId: string, evidenceId: string): void { this.repo.deleteEvidence(profileId, evidenceId); }

  splitAllocation(profileId: string, allocationId: string, lines: AllocationLine[]): Allocation[] {
    this.repo.requireProfile(profileId);
    const result = splitAllocation(this.repo, profileId, allocationId, lines);
    this.repo.markReportsStale(profileId);
    return result;
  }

  allocationsDetailed(profileId: string): Allocation[] {
    this.repo.requireProfile(profileId);
    syncAllocations(this.repo, profileId);
    return listAllocationsDetailed(this.repo, profileId);
  }

  windowFor(profile: Profile, options: { start?: string; end?: string; now?: string; yesterday?: boolean }): { start: string; end: string; label: string } {
    const now = options.now ?? this.repo.clock();
    if (options.yesterday) {
      const yesterday = addDays(localDate(now, profile.timezone), -1);
      const range = dayWindow(yesterday, profile.timezone);
      return { ...range, label: yesterday };
    }
    if (options.start && options.end) return { start: options.start, end: options.end, label: `${options.start.slice(0, 10)} → ${options.end.slice(0, 10)}` };
    const suggested = suggestedDailyWindow({ now, timezone: profile.timezone, workingDays: profile.workingDays, holidays: profile.holidays, checkpoint: profile.checkpoint });
    return { start: suggested.start, end: suggested.end, label: suggested.suggestedDate };
  }

  state(profileId: string, options: StateOptions = {}): ReviewState {
    const profile = this.repo.requireProfile(profileId);
    let selection = options.selectionId ? this.repo.requireSelection(options.selectionId, profileId) : null;
    const window = selection
      ? { start: selection.windowStart, end: selection.windowEnd, label: localDate(selection.windowStart, profile.timezone) }
      : options.date
        ? { ...dayWindow(options.date, profile.timezone), label: options.date }
        : this.windowFor(profile, options);
    const sources = this.repo.listSources(profileId);
    const allEvidence = this.repo.listEvidence(profileId);
    const hiddenSources = new Set(sources.filter((source) => source.hidden || !source.enabled).map((source) => source.id));
    const threads = allEvidence.filter((evidence) => inHalfOpenRange(evidence.timestamp, window));
    if (!selection) {
      const ids = selectedEvidenceIds(threads.filter((evidence) => !hiddenSources.has(evidence.sourceId)).map((evidence) => evidence.id));
      selection = this.repo.createSelection({ profileId, evidenceIds: ids, windowStart: window.start, windowEnd: window.end });
    }
    const selectedSet = new Set(selection.evidenceIds);
    const allActivities = this.repo.listActivities(profileId);
    const windowStartDate = localDate(window.start, profile.timezone);
    const windowEndDate = localDate(new Date(new Date(window.end).getTime() - 1).toISOString(), profile.timezone);
    const activities = allActivities.map((activity) => ({
      ...activity,
      timeEntries: activity.timeEntries.filter((entry) => entry.workDate >= windowStartDate && entry.workDate <= windowEndDate),
    }));
    const included = activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selectedSet.has(evidence.id)));
    syncAllocations(this.repo, profileId);
    const allocations = listAllocationsDetailed(this.repo, profileId);
    const includedIds = new Set(included.map((activity) => activity.id));
    const allocatedSeconds = allocations.filter((item) => includedIds.has(item.activityId ?? '')).reduce((sum, item) => sum + item.seconds, 0);
    const timeSummary = summarizeTime(included);
    const confirmedSeconds = timeSummary.confirmedSeconds;
    const policy = this.repo.latestPolicy(profileId);
    const warnings: string[] = [];
    for (const source of sources) {
      if (source.lastError) warnings.push(`${source.type}: ${source.lastError}`);
      if (source.coverage.partial) warnings.push(`${source.type}: partial coverage — ${source.coverage.warnings[0] ?? 'unreadable records were quarantined'}`);
      if (!source.enabled) warnings.push(`${source.type}: disconnected`);
    }
    if (confirmedSeconds > 0 && !policy) warnings.push('No policy is configured; all confirmed time remains unclassified.');
    if (timeSummary.unresolvedOverlapSeconds > 0) warnings.push(`${timeSummary.unresolvedOverlapSeconds} seconds overlap and require assignment before submission.`);
    if (timeSummary.durationOnly) warnings.push('Duration-only entries cannot be checked for overlap.');
    const unmatched = included.filter((activity) => !activity.issue && activity.timeEntries.some((entry) => (entry.confirmedSeconds ?? 0) > 0)).length;
    const checkpoint = profile.checkpoint;
    const missedItems = checkpoint
      ? allEvidence.filter((evidence) => new Date(evidence.timestamp).getTime() < new Date(checkpoint).getTime() && new Date(evidence.createdAt).getTime() > new Date(checkpoint).getTime())
      : [];
    const missingEvidence = included.filter((activity) => activity.evidence.length === 0 && !activity.confidenceReason.startsWith('Manually added')).length;
    return {
      schemaVersion: SCHEMA_VERSION, profile, window, sources, threads, activities, selection,
      coverage: sources.map((source) => source.coverage), warnings, missedItems,
      summary: {
        ...timeSummary, unallocatedSeconds: Math.max(0, confirmedSeconds - allocatedSeconds),
        selectedThreads: selection.evidenceIds.length, includedActivities: included.length,
        unmatchedIssues: unmatched, missingEvidence,
      },
    };
  }

  createSelection(profileId: string, input: { evidenceIds: string[]; evidenceParts?: Record<string, string[]>; start?: string; end?: string; now?: string }): { selectionId: string } {
    const profile = this.repo.requireProfile(profileId);
    const window = this.windowFor(profile, { start: input.start, end: input.end, now: input.now });
    const selection = this.repo.createSelection({
      profileId, evidenceIds: input.evidenceIds, evidenceParts: input.evidenceParts ?? {},
      windowStart: window.start, windowEnd: window.end,
    });
    return { selectionId: selection.id };
  }

  list(profileId: string, options: { yesterday?: boolean; json?: boolean; selectionId?: string; date?: string; start?: string; end?: string; now?: string } = {}): ListResponse {
    const profile = this.repo.requireProfile(profileId);
    const state = this.state(profileId, { ...options });
    const selected = new Set(state.selection.evidenceIds);
    const included = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selected.has(evidence.id)));
    const coverage = state.sources.map((source) => ({ sourceId: source.id, type: source.type, coverage: source.coverage, error: source.lastError }));
    return {
      schemaVersion: SCHEMA_VERSION, profileId, window: { start: state.window.start, end: state.window.end },
      coverage, items: included, warnings: state.warnings, nextCursor: null, selectionId: state.selection.id,
    };
  }

  report(profileId: string, input: { selectionId: string; audience: Audience; locale?: Locale; format?: OutputFormat; excel?: boolean }): ReportResult {
    const profile = this.repo.requireProfile(profileId);
    return generateReport(this.repo, profile, {
      selectionId: input.selectionId, audience: input.audience,
      locale: input.locale ?? profile.locale, format: input.format ?? (input.audience === 'allocation' ? 'csv' : input.audience === 'worklog' ? 'json' : 'markdown'),
      excel: input.excel,
    });
  }

  worklogDrafts(profileId: string, selectionId: string, locale?: Locale): { drafts: WorklogDraft[]; warnings: string[] } {
    const profile = this.repo.requireProfile(profileId);
    const selection = this.repo.requireSelection(selectionId, profileId);
    const activities = selectionActivities(this.repo, profile, selection);
    const built = buildWorklogDrafts(this.repo, profile, activities, locale ?? profile.locale);
    for (const draft of built.drafts) {
      this.repo.saveDeliveryDraft(profileId, { issue: draft.issueKey, entryRevision: draft.entryRevision, payloadDigest: JSON.stringify(draft), payload: JSON.stringify(draft) });
    }
    return built;
  }

  finalize(profileId: string, selectionId: string): Profile {
    return finalizeDaily(this.repo, this.repo.requireProfile(profileId), selectionId);
  }

  previewSource(profileId: string, type: SourceType, locator: string) { return this.previewImport(profileId, type, locator); }

  resolveEvidence(profileId: string, evidenceId: string) {
    return resolveEvidenceFromSource(this.repo, this.repo.requireProfile(profileId), evidenceId);
  }

  deleteBefore(profileId: string, instant: string): number {
    this.repo.requireProfile(profileId);
    const rows = this.repo.listEvidence(profileId).filter((evidence) => new Date(evidence.timestamp).getTime() < new Date(instant).getTime());
    for (const evidence of rows) this.repo.deleteEvidence(profileId, evidence.id);
    return rows.length;
  }

  purge(profileId: string): void { this.repo.purgeProfile(profileId); }

  rebuildIndex(profileId: string): { sources: number; imported: number } {
    const profile = this.repo.requireProfile(profileId);
    const sources = this.repo.listSources(profileId);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM activities WHERE profile_id=?').run(profileId);
      this.db.prepare('DELETE FROM evidence WHERE profile_id=?').run(profileId);
      this.db.prepare('DELETE FROM allocations WHERE profile_id=?').run(profileId);
      this.db.prepare('UPDATE sources SET import_cursor=NULL,coverage=? WHERE profile_id=?').run(JSON.stringify(emptyCoverage()), profileId);
    })();
    let imported = 0;
    for (const source of sources.filter((item) => item.enabled)) {
      try { imported += importSource(this.repo, this.repo.requireProfile(profileId), source.type, source.locator, { consent: true, hidden: source.hidden }).imported; }
      catch { /* source error is recorded on the source */ }
    }
    return { sources: sources.length, imported };
  }
}

export function yesterdayDate(profile: Profile, now: string): string { return addDays(localDate(now, profile.timezone), -1); }
export function previousWorkDate(profile: Profile, now: string): string { return previousWorkingDay(localDate(now, profile.timezone), profile.workingDays, profile.holidays); }
