import { WorkRules } from '../app/rules.js';
import { AGENT_TASK_MARKER } from '../integrations/agent-runner.js';
import type { Activity, ActivityStatus, ImportResult, Profile, SourceType } from '../contracts.js';
import { getAdapter } from '../sources/registry.js';
import { canonicalAuthorizedPath } from '../sources/security.js';
import type { ImportedRecord } from '../sources/types.js';
import { inferHumanWindows } from '../time/engine.js';
import { digest } from '../util/id.js';
import { localDate, secondsBetween } from '../util/time.js';
import { emptyCoverage, type Repository } from './repository.js';

const STATUS_WORDS: Array<[RegExp, ActivityStatus]> = [
  [/\b(?:verified|confirmed|tested)\b/i, 'verified'],
  [/\b(?:delivered|released|shipped|handed over)\b/i, 'delivered'],
  [/\b(?:blocked|waiting|blocker)\b/i, 'blocked'],
  [/\b(?:implemented|merged|committed|built|fixed)\b/i, 'implemented'],
  [/\b(?:drafted|draft|prepared|wrote)\b/i, 'drafted'],
  [/\b(?:investigat|debug|analys|diagnos)/i, 'investigated'],
  [/\b(?:discussed|agreed|meeting|workshop|call|pilot)\b/i, 'discussed'],
];

function inferStatus(record: ImportedRecord): ActivityStatus {
  if (record.status) return record.status;
  const text = `${record.title} ${record.excerpt}`;
  for (const [pattern, status] of STATUS_WORDS) if (pattern.test(text)) return status;
  return 'unknown';
}

function normalizeTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9ăâîșț]+/gi, ' ').trim();
}

function isExcluded(profile: Profile, sourceHidden: boolean, record: ImportedRecord): boolean {
  if (sourceHidden) return true;
  const haystack = `${record.locator} ${record.title} ${record.excerpt}`.toLowerCase();
  return profile.exclusions.some((pattern) => pattern && haystack.includes(pattern.toLowerCase()));
}

function findCandidate(repo: Repository, profileId: string, record: ImportedRecord): { activity: Activity; reason: string } | null {
  const activities = repo.listActivities(profileId).filter((activity) => !activity.excluded && !activity.private);
  if (record.issue) {
    const match = activities.find((activity) => activity.issue === record.issue && (!record.client || !activity.client || activity.client === record.client));
    if (match) return { activity: match, reason: `Exact issue key ${record.issue} matched within profile and project` };
  }
  if (record.project) {
    const match = activities.find((activity) => !activity.issue && activity.project === record.project && normalizeTitle(activity.originalTitle) === normalizeTitle(record.title));
    if (match) return { activity: match, reason: `Same project and normalized title within profile` };
  }
  return null;
}

function addProposedTime(repo: Repository, profile: Profile, activity: Activity, record: ImportedRecord): void {
  if (record.evidenceType === 'agent-thread') {
    for (const [index, window] of inferHumanWindows(record.parts ?? [], profile.timezone, profile.joinMinutes).entries()) {
      repo.addTimeEntry({
        activityId: activity.id, workDate: window.workDate, startAt: window.start, endAt: window.end,
        proposedSeconds: window.seconds, confirmedSeconds: null, origin: 'inferred', stableKey: `${activity.id}:${record.nativeId}:${index}`,
      });
    }
    return;
  }
  if (record.evidenceType === 'calendar' && record.attendance && record.endTimestamp) {
    const seconds = secondsBetween(record.timestamp, record.endTimestamp);
    repo.addTimeEntry({
      activityId: activity.id, workDate: localDate(record.timestamp, profile.timezone), startAt: record.timestamp,
      endAt: record.endTimestamp, proposedSeconds: seconds, confirmedSeconds: null, origin: 'calendar',
      stableKey: `${activity.id}:${record.nativeId}`,
    });
    return;
  }
  if (record.evidenceType === 'activity-note') {
    repo.addTimeEntry({
      activityId: activity.id, workDate: localDate(record.timestamp, profile.timezone),
      proposedSeconds: record.minutes === undefined ? null : Math.round(record.minutes * 60),
      confirmedSeconds: null, origin: 'imported', stableKey: `${activity.id}:${record.nativeId}`,
    });
  }
}

export function importSource(
  repo: Repository,
  profile: Profile,
  type: SourceType,
  locator: string,
  options: { consent: boolean; hidden?: boolean; enabled?: boolean } = { consent: false },
): ImportResult {
  const adapter = getAdapter(type);
  const canonical = canonicalAuthorizedPath(profile, locator, options.consent);
  const existing = repo.listSources(profile.id).find((source) => source.type === type && source.locator === canonical);
  const source = repo.upsertSource({
    profileId: profile.id, type, locator: canonical, parserVersion: adapter.parserVersion,
    hidden: options.hidden ?? existing?.hidden, enabled: options.enabled ?? existing?.enabled,
  });
  let imported = 0;
  let duplicates = 0;
  try {
    const read = adapter.readSince(canonical, { timezone: profile.timezone, cursor: source.importCursor, selfEmail: repo.getGlobalSettings().preferences.timesheetEmail || null });
    const warnings = [...read.coverage.warnings];
    const rules = new WorkRules(repo);
    repo.db.transaction(() => {
      for (const record of read.records) {
        // Jobs Daydiff itself gave to an agent are not the person's work.
        if (record.parts?.find((part) => part.actor === 'human')?.text.startsWith(AGENT_TASK_MARKER)) continue;
        const timestamp = new Date(record.timestamp).toISOString();
        const endTimestamp = record.endTimestamp ? new Date(record.endTimestamp).toISOString() : null;
        const nativeId = record.nativeId || digest(`${record.timestamp}\u001f${record.title}\u001f${record.excerpt}`);
        const upserted = repo.upsertEvidence({
          profileId: profile.id, sourceId: source.id, nativeId, timestamp, endTimestamp,
          actor: record.actor ?? null, locator: record.locator, digest: digest(JSON.stringify([nativeId, timestamp, endTimestamp, record.title, record.excerpt, record.parts ?? []])),
          excerpt: record.excerpt, evidenceType: record.evidenceType, title: record.title,
          project: record.project ?? null, client: record.client ?? null, issue: record.issue ?? null,
          metadata: { ...record.metadata, parts: record.parts ?? [], minutes: record.minutes, attendance: record.attendance },
        });
        if (upserted.duplicate) duplicates += 1;
        else imported += 1;
        const evidence = upserted.evidence;
        const linked = repo.db.prepare('SELECT 1 FROM activity_evidence WHERE evidence_id=? LIMIT 1').get(evidence.id);
        if (linked) continue;
        const excluded = isExcluded(profile, source.hidden, record);
        const candidate = excluded ? null : findCandidate(repo, profile.id, record);
        if (candidate) {
          repo.linkEvidence(candidate.activity.id, evidence.id);
          repo.db.prepare('UPDATE activities SET revision=revision+1,updated_at=? WHERE id=?').run(repo.clock(), candidate.activity.id);
          const refreshed = repo.requireActivity(candidate.activity.id);
          addProposedTime(repo, profile, refreshed, record);
          repo.audit(profile.id, 'activity', refreshed.id, 'evidence', null, evidence.id, candidate.reason, refreshed.revision);
        } else {
          let client = record.client ? repo.ensureClientByName(profile.id, record.client) : null;
          let project = record.project ? repo.ensureProjectByName(profile.id, record.project, client?.id ?? null) : null;
          // A rule the person accepted places work from a known folder.
          if (!project && !client) {
            const ruled = rules.projectFor(profile.id, type, record.locator, record.title);
            project = ruled ? repo.listProjects(profile.id).find((item) => item.id === ruled) ?? null : null;
            client = project?.clientId ? repo.listClients(profile.id).find((item) => item.id === project!.clientId) ?? null : null;
          }
          const activity = repo.createActivity({
            profileId: profile.id, title: record.title, status: inferStatus(record), project: project?.name ?? record.project ?? null,
            client: client?.name ?? record.client ?? null, clientId: client?.id ?? null, projectId: project?.id ?? null,
            issue: record.issue ?? null,
            confidenceReason: excluded
              ? 'Excluded by profile exclusion rule or hidden source'
              : record.issue
                ? `Explicit issue key ${record.issue} parsed from evidence`
                : 'No deterministic match; grouped as a separate activity',
            excluded, private: excluded, stableKey: `new:${evidence.id}:${record.issue ?? normalizeTitle(record.title)}`,
          });
          repo.linkEvidence(activity.id, evidence.id);
          const linkedActivity = repo.requireActivity(activity.id);
          addProposedTime(repo, profile, linkedActivity, record);
        }
      }
    })();
    const merged = {
      ...read.coverage,
      records: read.coverage.records,
      warnings,
    };
    repo.updateSource(source.id, { coverage: merged, lastError: null, importCursor: read.nextCursor });
    repo.markReportsStale(profile.id);
    return {
      schemaVersion: '1.0.0', profileId: profile.id, sourceId: source.id, imported, duplicates,
      quarantined: merged.quarantined, warnings, coverage: merged,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown import failure';
    repo.updateSource(source.id, { lastError: message, coverage: { ...emptyCoverage(), warnings: [message], partial: true } });
    throw error;
  }
}

export function previewSource(profile: Profile, type: SourceType, locator: string): { available: boolean; summary: string; wouldAccess: string[] } {
  const adapter = getAdapter(type);
  try { return adapter.preview(locator, { timezone: profile.timezone }); }
  catch (error) { return { available: false, summary: error instanceof Error ? error.message : 'Unreadable source', wouldAccess: [locator] }; }
}

export function resolveEvidenceFromSource(repo: Repository, profile: Profile, evidenceId: string): { evidenceId: string; excerpt: string; locator: string; nativeId: string } | null {
  const evidence = repo.requireEvidence(evidenceId);
  if (evidence.profileId !== profile.id || evidence.deleted) return null;
  const source = repo.requireSource(evidence.sourceId);
  const adapter = getAdapter(source.type);
  try {
    const canonical = canonicalAuthorizedPath(profile, source.locator, true);
    const original = adapter.resolveEvidence(canonical, evidence.nativeId, { timezone: profile.timezone, selfEmail: repo.getGlobalSettings().preferences.timesheetEmail || null });
    return original
      ? { evidenceId, excerpt: original.excerpt, locator: original.locator, nativeId: original.nativeId }
      : { evidenceId, excerpt: evidence.excerpt, locator: evidence.locator, nativeId: evidence.nativeId };
  } catch {
    return { evidenceId, excerpt: evidence.excerpt, locator: evidence.locator, nativeId: evidence.nativeId };
  }
}
