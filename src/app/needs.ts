import type { Activity, AiSuggestion, Evidence, NeedItem, Source, SourceType, TimeEntry } from '../contracts.js';
import { activityWorkspace, type RuleSuggestion } from './rules.js';

/** Jira-style issue keys, e.g. APP-42. */
const ISSUE_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/;

const CALENDAR_TYPES = new Set<string>(['calendar-csv', 'calendar-ics']);

function isCalendar(evidence: Evidence, sources: Map<string, Source>): boolean {
  return evidence.evidenceType === 'calendar' || CALENDAR_TYPES.has(sources.get(evidence.sourceId)?.type ?? '');
}

function keyIn(text: string | null | undefined): string | null {
  if (!text) return null;
  return ISSUE_KEY.exec(text)?.[1] ?? null;
}

/** The most common issue key mentioned by the activity's own evidence, if any. */
function issueFromEvidence(activity: Activity): string | null {
  const counts = new Map<string, number>();
  for (const evidence of activity.evidence) {
    const texts = [evidence.title, evidence.excerpt, ...(evidence.metadata.parts ?? []).map((part) => part.text)];
    const keys = new Set([evidence.issue, ...texts.map(keyIn)].filter((key): key is string => Boolean(key)));
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return Math.min(new Date(aEnd).getTime(), new Date(bEnd).getTime()) > Math.max(new Date(aStart).getTime(), new Date(bStart).getTime());
}

/** A key from a calendar event that overlaps one of the activity's timed entries. */
function issueFromCalendar(activity: Activity, calendar: Evidence[]): string | null {
  for (const entry of activity.timeEntries) {
    if (!entry.startAt || !entry.endAt) continue;
    for (const event of calendar) {
      if (!event.endTimestamp || !overlaps(entry.startAt, entry.endAt, event.timestamp, event.endTimestamp)) continue;
      const key = event.issue ?? keyIn(event.title) ?? keyIn(event.excerpt);
      if (key) return key;
    }
  }
  return null;
}

function seconds(entries: TimeEntry[], pick: (entry: TimeEntry) => number | null): number {
  return entries.reduce((sum, entry) => sum + (pick(entry) ?? 0), 0);
}

/**
 * The open questions for a day, in the order the user should answer them. Pure: reads the
 * review state, never changes it.
 */
export function computeNeeds(input: {
  included: Activity[];
  threads: Evidence[];
  sources: Source[];
  selectedSet: Set<string>;
  excludedIds: Set<string>;
  activityByEvidence: Map<string, Activity>;
  /** Proposals from the person's agent CLI, by activity id. */
  ai?: Map<string, AiSuggestion>;
  /** Rules worth offering, see WorkRules.suggestions. */
  rules?: RuleSuggestion[];
}): NeedItem[] {
  const sources = new Map(input.sources.map((source) => [source.id, source]));
  const calendar = input.threads.filter((evidence) => isCalendar(evidence, sources) && !evidence.deleted);
  const needs: NeedItem[] = [];
  const base = { activityId: null, evidenceId: null, entryIds: [], seconds: null, issue: null, basis: 'none' as const, startAt: null, endAt: null, otherTitle: null, suggestedTitle: null, reason: null, rule: null };

  for (const activity of input.included) {
    const unconfirmed = activity.timeEntries.filter((entry) => entry.confirmedSeconds === null);
    const confirmed = seconds(activity.timeEntries, (entry) => entry.confirmedSeconds);
    if (unconfirmed.length > 0) {
      const proposed = seconds(unconfirmed, (entry) => entry.proposedSeconds);
      const first = [...unconfirmed].filter((entry) => entry.startAt).sort((a, b) => a.startAt!.localeCompare(b.startAt!))[0];
      needs.push({
        ...base, id: `time:${activity.id}`, kind: 'time', activityId: activity.id, title: activity.title,
        entryIds: unconfirmed.map((entry) => entry.id), seconds: proposed > 0 ? proposed : null,
        basis: proposed > 0 ? 'proposed' : 'none', startAt: first?.startAt ?? null, endAt: first?.endAt ?? null,
      });
    }
    const hasTime = confirmed > 0 || seconds(unconfirmed, (entry) => entry.proposedSeconds) > 0;
    const ai = input.ai?.get(activity.id);
    if (!activity.issue && hasTime) {
      const fromEvidence = issueFromEvidence(activity);
      const fromCalendar = fromEvidence ? null : issueFromCalendar(activity, calendar);
      // The person's own evidence wins; the agent's guess only fills a gap.
      const fromAi = fromEvidence || fromCalendar ? null : ai?.issue ?? null;
      needs.push({
        ...base, id: `issue:${activity.id}`, kind: 'issue', activityId: activity.id, title: activity.title,
        issue: fromEvidence ?? fromCalendar ?? fromAi,
        basis: fromEvidence ? 'evidence' : fromCalendar ? 'calendar' : fromAi ? 'ai' : 'none',
        reason: fromAi ? ai?.reason ?? null : null,
      });
    }
    if (ai?.title && ai.title.trim() && ai.title.trim() !== activity.title.trim()) {
      needs.push({
        ...base, id: `title:${activity.id}:${ai.createdAt}`, kind: 'title', activityId: activity.id, title: activity.title,
        suggestedTitle: ai.title.trim(), basis: 'ai', reason: ai.reason,
      });
    }
  }

  // A rule is offered on a day that has work from its folder, once per folder.
  if (input.rules && input.rules.length > 0) {
    const types = new Map<string, SourceType>(input.sources.map((source) => [source.id, source.type]));
    const here = new Set(input.included.map((activity) => activityWorkspace(activity, types)?.key).filter(Boolean));
    const offered = new Set<string>();
    for (const rule of [...input.rules].sort((a, b) => b.count - a.count)) {
      if (!here.has(rule.workspace) || offered.has(rule.workspace)) continue;
      offered.add(rule.workspace);
      needs.push({ ...base, id: `rule:${rule.workspace}:${rule.projectId}`, kind: 'rule', title: rule.label, otherTitle: rule.project, rule });
    }
  }

  const timed = input.included.flatMap((activity) => activity.timeEntries
    .filter((entry) => entry.overlapState === 'UNRESOLVED' && entry.startAt && entry.endAt && (entry.confirmedSeconds ?? 0) > 0)
    .map((entry) => ({ activity, entry })));
  const seenPairs = new Set<string>();
  for (const a of timed) {
    for (const b of timed) {
      if (a.entry.id >= b.entry.id || a.activity.id === b.activity.id) continue;
      const start = Math.max(new Date(a.entry.startAt!).getTime(), new Date(b.entry.startAt!).getTime());
      const end = Math.min(new Date(a.entry.endAt!).getTime(), new Date(b.entry.endAt!).getTime());
      if (end <= start) continue;
      const pair = [a.entry.id, b.entry.id].join(':');
      if (seenPairs.has(pair)) continue;
      seenPairs.add(pair);
      needs.push({
        ...base, id: `overlap:${pair}`, kind: 'overlap', activityId: a.activity.id, title: a.activity.title,
        otherTitle: b.activity.title, entryIds: [a.entry.id, b.entry.id], seconds: Math.round((end - start) / 1000),
        startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(),
      });
    }
  }

  for (const event of calendar) {
    if (input.selectedSet.has(event.id) || input.excludedIds.has(event.id)) continue;
    if (event.metadata.attendance === false) continue;
    const owner = input.activityByEvidence.get(event.id);
    if (owner && (owner.excluded || owner.private)) continue;
    const length = event.endTimestamp ? Math.round((new Date(event.endTimestamp).getTime() - new Date(event.timestamp).getTime()) / 1000) : null;
    needs.push({
      ...base, id: `gap:${event.id}`, kind: 'gap', evidenceId: event.id, activityId: owner?.id ?? null, title: event.title,
      seconds: length && length > 0 ? length : null, basis: 'calendar', startAt: event.timestamp, endAt: event.endTimestamp,
      issue: event.issue ?? keyIn(event.title),
    });
  }
  return needs;
}
