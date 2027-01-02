import {
  SCHEMA_VERSION, TEMPLATE_VERSION,
  type Activity, type Allocation, type Audience, type Evidence, type Locale, type OutputFormat,
  type Profile, type ReportResult, type Selection, type WorklogDraft,
} from '../contracts.js';
import type { Repository } from '../index/repository.js';
import { issueExists } from '../issues/catalog.js';
import { listAllocationsDetailed, syncAllocations, currencyTotals } from '../allocation/service.js';
import { activityExcludedByRules, evidenceExcludedByRules } from '../providers/exclusions.js';
import { providerIdForSourceType } from '../providers/registry.js';
import { digest } from '../util/id.js';
import { stringifyCsv } from '../util/csv.js';
import { isTrackerFormat, timesheetCsv, timesheetMarkdown, timesheetRows, trackerCsv } from './timesheet.js';
import type { AppPreferences } from '../contracts.js';
import { localDate } from '../util/time.js';

const ALLOCATION_HEADER = 'work_date,entity,project,cost_center,activity_id,issue,description,confirmed_seconds,billability,budget_category,phase,suggested_treatment,policy_version,reason,review_state,approved_treatment,currency,estimated_cost,evidence_refs';

const LABELS = {
  en: {
    daily: 'Daily update', weekly: 'Weekly review', handover: 'Shift handover', client: 'Client update',
    worklog: 'Jira worklog drafts', allocation: 'Finance allocation review',
    outcomes: 'Outcomes', next: 'Suggested next steps', blockers: 'Blockers', open: 'Open work',
    state: 'Current state', attempted: 'Attempted actions', pending: 'Pending checks', owner: 'Known owner',
    unassigned: 'Unassigned', evidence: 'Evidence', noWork: 'No included work matches this selection.',
    window: 'Window', workDate: 'Work date', draft: 'Local draft — nothing has been sent to Jira.',
    unmatched: 'Unmatched confirmed work remains visible for issue matching.',
    exceptions: 'Exceptions', totals: 'Estimated cost totals by currency (management estimate, not approved)',
    missingRate: 'Unknown cost (missing rate or currency)', financeNote: 'All rows remain PENDING_REVIEW; approved treatment is intentionally blank.',
  },
  ro: {
    daily: 'Actualizare zilnică', weekly: 'Recapitulare săptămânală', handover: 'Predare de tură', client: 'Actualizare pentru client',
    worklog: 'Ciorne de pontaj Jira', allocation: 'Revizuire alocare financiară',
    outcomes: 'Rezultate', next: 'Pași următori propuși', blockers: 'Blocaje', open: 'Lucru deschis',
    state: 'Stare curentă', attempted: 'Acțiuni încercate', pending: 'Verificări în așteptare', owner: 'Responsabil cunoscut',
    unassigned: 'Neatribuit', evidence: 'Dovezi', noWork: 'Nicio activitate inclusă nu corespunde selecției.',
    window: 'Interval', workDate: 'Data lucrului', draft: 'Ciornă locală — nimic nu a fost trimis către Jira.',
    unmatched: 'Munca confirmată fără tichet rămâne vizibilă pentru potrivire.',
    exceptions: 'Excepții', totals: 'Cost estimat total pe monede (estimare de management, neaprobată)',
    missingRate: 'Cost necunoscut (lipsă tarif sau monedă)', financeNote: 'Toate rândurile rămân PENDING_REVIEW; tratamentul aprobat este intenționat gol.',
  },
} as const;

type LabelSet = { [K in keyof typeof LABELS.en]: string };

function labelsFor(profile: Profile, locale: Locale): LabelSet {
  const labels: LabelSet = LABELS[locale];
  if (locale !== 'ro' || !profile.noDiacritics) return labels;
  return Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, stripDiacritics(value)])) as LabelSet;
}

export function stripDiacritics(value: string): string {
  const map: Record<string, string> = { ă: 'a', â: 'a', î: 'i', ș: 's', ț: 't', Ă: 'A', Â: 'A', Î: 'I', Ș: 'S', Ț: 'T' };
  return value.replace(/[ăâîșțĂÂÎȘȚ]/g, (character) => map[character] ?? character);
}

function localize(value: string, locale: Locale, noDiacritics: boolean): string {
  return locale === 'ro' && noDiacritics ? stripDiacritics(value) : value;
}

export function titleOf(activity: Activity, locale: Locale, noDiacritics: boolean): string {
  return localize((locale === 'ro' ? activity.titleRo : null) ?? activity.title, locale, noDiacritics);
}

function contextOf(activity: Activity, locale: Locale, noDiacritics: boolean): string | null {
  const value = locale === 'ro' ? activity.contextRo ?? activity.context : activity.context;
  return value ? localize(value, locale, noDiacritics) : null;
}

function blockerOf(activity: Activity, locale: Locale, noDiacritics: boolean): string | null {
  const value = locale === 'ro' ? activity.blockerRo ?? activity.blocker : activity.blocker;
  return value ? localize(value, locale, noDiacritics) : null;
}

function sentence(value: string): string {
  const trimmed = value.trim().replace(/[.;]+$/, '');
  return trimmed.length > 0 ? `${trimmed}.` : '';
}

function windowLabel(window: { start: string; end: string }, profile: Profile): string {
  const startDate = localDate(window.start, profile.timezone);
  const endDate = localDate(new Date(new Date(window.end).getTime() - 1).toISOString(), profile.timezone);
  return startDate === endDate ? startDate : `${startDate} → ${endDate}`;
}

export function selectionActivities(repo: Repository, profile: Profile, selection: Selection): Activity[] {
  const evidenceIds = new Set(selection.evidenceIds);
  const exclusions = repo.listReviewExclusions(profile.id);
  const sources = new Map(repo.listSources(profile.id).map((source) => [source.id, source]));
  const evidenceAllowed = (activity: Activity, evidence: Evidence): boolean => {
    if (!evidenceIds.has(evidence.id)) return false;
    const source = sources.get(evidence.sourceId);
    if (source && (source.hidden || !source.enabled)) return false;
    const providerId = source ? providerIdForSourceType(source.type) : null;
    return !evidenceExcludedByRules(evidence, activity, exclusions, providerId);
  };
  const activities = repo.listActivities(profile.id).filter((activity) =>
    !activity.excluded && !activity.private && !activityExcludedByRules(activity, exclusions)
    && activity.evidence.some((evidence) => evidenceAllowed(activity, evidence)));
  return activities.map((activity) => ({
    ...activity,
    evidence: activity.evidence
      .filter((evidence) => evidenceAllowed(activity, evidence))
      .map((evidence): Evidence => {
        const allowed = selection.evidenceParts[evidence.id];
        if (!allowed || !evidence.metadata.parts) return evidence;
        return { ...evidence, metadata: { ...evidence.metadata, parts: evidence.metadata.parts.filter((part) => allowed.includes(part.id)) } };
      }),
  }));
}

export function buildWorklogDrafts(repo: Repository, profile: Profile, activities: Activity[], locale: Locale): { drafts: WorklogDraft[]; warnings: string[] } {
  const drafts: WorklogDraft[] = [];
  const warnings: string[] = [];
  for (const activity of activities) {
    for (const entry of activity.timeEntries) {
      if (!activity.issue || !entry.confirmedSeconds || entry.confirmedSeconds <= 0) continue;
      const verified = issueExists(repo, profile.id, activity.issue);
      if (!verified) warnings.push(`${activity.issue} is manually supplied and unverified in the issue catalog.`);
      drafts.push({
        destination: 'jira-local-draft', issueKey: activity.issue, workDate: entry.workDate,
        started: entry.startAt, durationSeconds: entry.confirmedSeconds, description: titleOf(activity, locale, profile.noDiacritics),
        activityId: activity.id, timeEntryId: entry.id, entryRevision: entry.revision, issueVerification: verified ? 'catalog' : 'manual-unverified',
        approvalRequired: true,
      });
    }
  }
  const unmatchedSeconds = activities.flatMap((activity) => activity.timeEntries)
    .filter((entry) => entry.confirmedSeconds && entry.confirmedSeconds > 0 && !activities.find((activity) => activity.timeEntries.includes(entry))?.issue)
    .reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  if (unmatchedSeconds > 0) warnings.push(`${localize(LABELS[locale].unmatched, locale, profile.noDiacritics)} (${unmatchedSeconds} seconds)`);
  return { drafts, warnings };
}

export function allocationCsv(allocations: Allocation[], excel = false): string {
  const rows = allocations.map((item) => [
    item.workDate ?? '', item.entity ?? '', item.project ?? '', item.costCenter ?? '', item.activityId ?? '',
    item.issue ?? '', item.description ?? '', item.seconds, item.billability, item.budgetCategory ?? '',
    item.phase ?? '', item.suggestion, item.policyVersion ?? '', item.rationale, item.reviewState, '',
    item.currency ?? '', item.estimatedCost ?? '', item.evidenceRefs.join(';'),
  ]);
  return stringifyCsv(ALLOCATION_HEADER.split(','), rows, excel);
}

function outcomesMarkdown(activities: Activity[], locale: Locale, noDiacritics: boolean): string[] {
  return activities.map((activity) => sentence(titleOf(activity, locale, noDiacritics)));
}

function nextSteps(activities: Activity[], locale: Locale, noDiacritics: boolean): { next: string[]; blockers: string[] } {
  const next: string[] = [];
  const blockers: string[] = [];
  for (const activity of activities) {
    const context = contextOf(activity, locale, noDiacritics);
    const blocker = blockerOf(activity, locale, noDiacritics);
    if (context) next.push(sentence(context));
    if (blocker) blockers.push(sentence(blocker));
  }
  return { next, blockers };
}

function dailyMarkdown(profile: Profile, activities: Activity[], selection: Selection, locale: Locale): string {
  const labels = labelsFor(profile, locale);
  if (activities.length === 0) return `# ${labels.daily}\n\n${labels.noWork}\n`;
  const { next, blockers } = nextSteps(activities, locale, profile.noDiacritics);
  const lines = [`# ${labels.daily} · ${windowLabel({ start: selection.windowStart, end: selection.windowEnd }, profile)}`, ''];
  lines.push(`**${labels.outcomes}**`, '', outcomesMarkdown(activities, locale, profile.noDiacritics).join(' '), '');
  if (next.length > 0) lines.push(`**${labels.next}**`, '', ...next.map((item) => `- ${item}`), '');
  if (blockers.length > 0) lines.push(`**${labels.blockers}**`, '', ...blockers.map((item) => `- ${item}`), '');
  return `${lines.join('\n').trim()}\n`;
}

function weeklyMarkdown(profile: Profile, activities: Activity[], selection: Selection, locale: Locale): string {
  const labels = labelsFor(profile, locale);
  const lines = [`# ${labels.weekly} · ${windowLabel({ start: selection.windowStart, end: selection.windowEnd }, profile)}`, ''];
  if (activities.length === 0) return `${lines[0]}\n\n${labels.noWork}\n`;
  const seen = new Set<string>();
  lines.push(`## ${labels.outcomes}`, '');
  for (const activity of activities) {
    const title = sentence(titleOf(activity, locale, profile.noDiacritics));
    if (seen.has(title)) continue;
    seen.add(title);
    lines.push(`- ${title} ${labels.evidence}: ${activity.evidence.map((item) => item.id).join(', ')}`);
  }
  const { next, blockers } = nextSteps(activities, locale, profile.noDiacritics);
  if (next.length + blockers.length > 0) {
    lines.push('', `## ${labels.open}`, '');
    for (const item of [...next, ...blockers]) if (!seen.has(item)) lines.push(`- ${item}`);
  }
  return `${lines.join('\n').trim()}\n`;
}

function handoverMarkdown(profile: Profile, activities: Activity[], locale: Locale): string {
  const labels = labelsFor(profile, locale);
  if (activities.length === 0) return `# ${labels.handover}\n\n${labels.noWork}\n`;
  const lines = [`# ${labels.handover}`, ''];
  for (const activity of activities) {
    const owner = activity.issue ?? activity.project ?? labels.unassigned;
    const blocker = blockerOf(activity, locale, profile.noDiacritics);
    const context = contextOf(activity, locale, profile.noDiacritics);
    lines.push(`## ${titleOf(activity, locale, profile.noDiacritics)}`, '');
    lines.push(`- ${labels.state}: ${activity.status}`);
    lines.push(`- ${labels.attempted}: ${activity.evidence.map((item) => sentence(item.title)).join(' ')}`);
    if (context) lines.push(`- ${labels.pending}: ${sentence(context)}`);
    if (blocker) lines.push(`- ${labels.blockers}: ${sentence(blocker)}`);
    lines.push(`- ${labels.owner}: ${owner}`, '');
  }
  return `${lines.join('\n').trim()}\n`;
}

function matchesClientBoundary(activity: Activity, boundaryName: string | null, boundaryClientId: string | null): boolean {
  if (!boundaryName && !boundaryClientId) return false;
  if (boundaryClientId && activity.clientId === boundaryClientId) return true;
  if (boundaryName && activity.client === boundaryName) return true;
  return false;
}

function clientMarkdown(profile: Profile, activities: Activity[], locale: Locale, boundaryName: string): { content: string; warnings: string[] } {
  const labels = labelsFor(profile, locale);
  const warnings: string[] = [];
  if (!boundaryName) {
    warnings.push('Client boundary is not configured; no client update was generated.');
    return { content: `# ${labels.client}\n\n${labels.noWork}\n`, warnings };
  }
  if (activities.length === 0) return { content: `# ${labels.client} · ${boundaryName}\n\n${labels.noWork}\n`, warnings };
  const { next, blockers } = nextSteps(activities, locale, profile.noDiacritics);
  const lines = [`# ${labels.client} · ${boundaryName}`, '', `## ${labels.outcomes}`, ''];
  for (const item of outcomesMarkdown(activities, locale, profile.noDiacritics)) lines.push(`- ${item}`);
  if (next.length + blockers.length > 0) {
    lines.push('', `## ${labels.next}`, '');
    for (const item of [...next, ...blockers]) lines.push(`- ${item}`);
  }
  return { content: `${lines.join('\n').trim()}\n`, warnings };
}

function jsonBody(audience: Audience, profile: Profile, selection: Selection, activities: Activity[], locale: Locale, extras: Record<string, unknown>): string {
  return JSON.stringify({
    schemaVersion: SCHEMA_VERSION, audience, locale, profileId: profile.id,
    window: { start: selection.windowStart, end: selection.windowEnd },
    activities: activities.map((activity) => ({
      id: activity.id, revision: activity.revision, title: titleOf(activity, locale, profile.noDiacritics),
      status: activity.status, project: activity.project, issue: activity.issue,
      context: contextOf(activity, locale, profile.noDiacritics), blocker: blockerOf(activity, locale, profile.noDiacritics),
      evidenceRefs: activity.evidence.map((item) => item.id), confirmedSeconds: activity.timeEntries.reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0),
    })),
    ...extras,
  }, null, 2);
}

export function generateReport(repo: Repository, profile: Profile, input: {
  selectionId: string; audience: Audience; locale: Locale; format: OutputFormat; excel?: boolean;
  clientId?: string | null; projectId?: string | null; person?: Pick<AppPreferences, 'timesheetName' | 'timesheetEmail'>;
}): ReportResult {
  if (isTrackerFormat(input.format) && input.audience !== 'timesheet') throw new Error(`The ${input.format} format is only for the timesheet`);
  const selection = repo.requireSelection(input.selectionId, profile.id);
  for (const evidenceId of selection.evidenceIds) {
    const evidence = repo.requireEvidence(evidenceId);
    if (evidence.deleted) throw new Error('Selection contains deleted evidence; select evidence again');
  }
  const filterClient = input.clientId ? repo.requireClientForProfile(input.clientId, profile.id) : null;
  const filterProject = input.projectId ? repo.requireProjectForProfile(input.projectId, profile.id) : null;
  if (filterClient && filterProject && filterProject.clientId !== null && filterProject.clientId !== filterClient.id) {
    throw new Error('Project does not belong to client');
  }
  const selectionPool = selectionActivities(repo, profile, selection);
  const allActivities = selectionPool.filter((activity) => {
    if (filterClient) {
      const matchClient = activity.clientId === filterClient.id
        || (!activity.clientId && activity.client && activity.client.trim().toLowerCase() === filterClient.name.trim().toLowerCase());
      if (!matchClient) return false;
    }
    if (filterProject) {
      const matchProject = activity.projectId === filterProject.id
        || (!activity.projectId && activity.project && activity.project.trim().toLowerCase() === filterProject.name.trim().toLowerCase());
      if (!matchProject) return false;
    }
    return true;
  });
  const warnings: string[] = [];
  let content = '';
  let activityRevisions = Object.fromEntries(allActivities.map((activity) => [activity.id, activity.revision]));
  let usedActivities = allActivities;

  if (input.audience === 'allocation') {
    syncAllocations(repo, profile.id);
    const allocations = listAllocationsDetailed(repo, profile.id).filter((allocation) =>
      allActivities.some((activity) => activity.id === allocation.activityId));
    if (input.format === 'csv') content = allocationCsv(allocations, input.excel);
    else if (input.format === 'json') {
      content = JSON.stringify({
        schemaVersion: SCHEMA_VERSION, audience: 'allocation', locale: input.locale,
        rows: allocations, totals: currencyTotals(allocations), reviewState: 'PENDING_REVIEW',
      }, null, 2);
    } else {
      const labels = labelsFor(profile, input.locale);
      const lines = [`# ${labels.allocation}`, '', labels.financeNote, ''];
      lines.push('| Work date | Project | Issue | Seconds | Treatment | Cost | Currency | State |', '|---|---|---|---:|---|---:|---|---|');
      for (const item of allocations) {
        lines.push(`| ${item.workDate ?? ''} | ${item.project ?? ''} | ${item.issue ?? ''} | ${item.seconds} | ${item.suggestion} | ${item.estimatedCost ?? labels.missingRate} | ${item.currency ?? ''} | ${item.reviewState} |`);
      }
      lines.push('', `## ${labels.totals}`, '');
      for (const total of currencyTotals(allocations)) {
        lines.push(`- ${total.currency ?? labels.missingRate}: ${total.estimatedCost ?? labels.missingRate} (${total.seconds} s)`);
      }
      lines.push('', `## ${labels.exceptions}`, '');
      const exceptions = allocations.filter((item) => item.suggestion === 'UNCLASSIFIED' || item.estimatedCost === null);
      if (exceptions.length === 0) lines.push('- None');
      for (const item of exceptions) lines.push(`- ${item.description ?? ''}: ${item.rationale}`);
      content = `${lines.join('\n')}\n`;
    }
  } else if (input.audience === 'timesheet') {
    const rows = timesheetRows(profile, allActivities, (activity) => titleOf(activity, input.locale, profile.noDiacritics));
    usedActivities = allActivities.filter((activity) => activity.timeEntries.some((entry) => (entry.confirmedSeconds ?? 0) > 0));
    activityRevisions = Object.fromEntries(usedActivities.map((activity) => [activity.id, activity.revision]));
    const person = input.person ?? { timesheetName: '', timesheetEmail: '' };
    if (isTrackerFormat(input.format)) {
      content = trackerCsv(input.format, rows, person, input.excel);
      if (input.format === 'harvest' && !person.timesheetName) warnings.push('Harvest matches entries by first and last name. Add your name in Settings, General.');
      if (input.format !== 'harvest' && !person.timesheetEmail) warnings.push(`${input.format === 'toggl' ? 'Toggl' : 'Clockify'} matches entries by email. Add your email in Settings, General.`);
    } else if (input.format === 'csv') content = timesheetCsv(rows, input.excel);
    else if (input.format === 'json') content = JSON.stringify({ schemaVersion: SCHEMA_VERSION, audience: 'timesheet', locale: input.locale, rows }, null, 2);
    else content = timesheetMarkdown(rows, input.locale);
    const unconfirmed = allActivities.filter((activity) => activity.timeEntries.some((entry) => !entry.confirmedSeconds && (entry.proposedSeconds ?? 0) > 0)).length;
    if (unconfirmed > 0) warnings.push(`${unconfirmed} ${unconfirmed === 1 ? 'task has' : 'tasks have'} time that is not confirmed yet and is left out.`);
  } else if (input.audience === 'worklog') {
    const built = buildWorklogDrafts(repo, profile, allActivities, input.locale);
    warnings.push(...built.warnings);
    if (input.format === 'json') {
      content = JSON.stringify({ schemaVersion: SCHEMA_VERSION, drafts: built.drafts, warnings, sent: false }, null, 2);
    } else if (input.format === 'csv') {
      content = stringifyCsv(
        ['destination', 'issue', 'work_date', 'started', 'duration_seconds', 'description', 'issue_verification', 'approval_required'],
        built.drafts.map((draft) => [draft.destination, draft.issueKey, draft.workDate, draft.started ?? '', draft.durationSeconds, draft.description, draft.issueVerification, 'true']),
        input.excel,
      );
    } else {
      const labels = labelsFor(profile, input.locale);
      const lines = [`# ${labels.worklog}`, '', labels.draft, ''];
      if (built.drafts.length === 0) lines.push(labels.noWork);
      for (const draft of built.drafts) {
        lines.push(`## ${draft.issueKey} · ${draft.workDate}`, '', `- ${draft.description}`, `- ${draft.durationSeconds} seconds (${Math.round(draft.durationSeconds / 60)} min)`, `- Start: ${draft.started ?? 'unknown'}`, `- Issue verification: ${draft.issueVerification}`, `- Approval required: yes`, '');
      }
      for (const warning of warnings) lines.push(`> ${warning}`);
      content = `${lines.join('\n').trim()}\n`;
    }
    for (const draft of built.drafts) {
      repo.saveDeliveryDraft(profile.id, {
        issue: draft.issueKey, entryRevision: draft.entryRevision,
        payloadDigest: digest(JSON.stringify(draft)), payload: JSON.stringify(draft),
      });
    }
  } else if (input.audience === 'client') {
    const boundaryName = filterClient?.name ?? profile.clientBoundary;
    const boundaryClientId = filterClient?.id ?? (boundaryName ? repo.findClientByName(profile.id, boundaryName)?.id ?? null : null);
    const safe = allActivities.filter((activity) => matchesClientBoundary(activity, boundaryName, boundaryClientId));
    const result = clientMarkdown(profile, safe, input.locale, boundaryName ?? '');
    warnings.push(...result.warnings);
    usedActivities = safe;
    activityRevisions = Object.fromEntries(usedActivities.map((activity) => [activity.id, activity.revision]));
    content = input.format === 'markdown'
      ? result.content
      : input.format === 'json'
        ? jsonBody('client', profile, selection, usedActivities, input.locale, { client: boundaryName ?? null })
        : stringifyCsv(['activity_id', 'title', 'status', 'request'], usedActivities.map((activity) => [
          activity.id, titleOf(activity, input.locale, profile.noDiacritics), activity.status,
          contextOf(activity, input.locale, profile.noDiacritics) ?? blockerOf(activity, input.locale, profile.noDiacritics) ?? '',
        ]), input.excel);
  } else if (input.audience === 'daily') {
    content = input.format === 'markdown'
      ? dailyMarkdown(profile, allActivities, selection, input.locale)
      : input.format === 'json'
        ? jsonBody('daily', profile, selection, allActivities, input.locale, { outcomes: outcomesMarkdown(allActivities, input.locale, profile.noDiacritics), ...nextSteps(allActivities, input.locale, profile.noDiacritics) })
        : stringifyCsv(['section', 'text'], [
          ...outcomesMarkdown(allActivities, input.locale, profile.noDiacritics).map((text) => ['outcome', text]),
          ...nextSteps(allActivities, input.locale, profile.noDiacritics).next.map((text) => ['next_step', text]),
          ...nextSteps(allActivities, input.locale, profile.noDiacritics).blockers.map((text) => ['blocker', text]),
        ], input.excel);
  } else if (input.audience === 'weekly') {
    content = input.format === 'markdown'
      ? weeklyMarkdown(profile, allActivities, selection, input.locale)
      : input.format === 'json'
        ? jsonBody('weekly', profile, selection, allActivities, input.locale, {})
        : stringifyCsv(['activity_id', 'title', 'status', 'evidence_refs'], allActivities.map((activity) => [activity.id, titleOf(activity, input.locale, profile.noDiacritics), activity.status, activity.evidence.map((item) => item.id).join(';')]), input.excel);
  } else if (input.audience === 'handover') {
    content = input.format === 'markdown'
      ? handoverMarkdown(profile, allActivities, input.locale)
      : input.format === 'json'
        ? jsonBody('handover', profile, selection, allActivities, input.locale, {})
        : stringifyCsv(['activity_id', 'title', 'state', 'pending', 'blocker', 'owner'], allActivities.map((activity) => [
          activity.id, titleOf(activity, input.locale, profile.noDiacritics), activity.status,
          contextOf(activity, input.locale, profile.noDiacritics) ?? '', blockerOf(activity, input.locale, profile.noDiacritics) ?? '',
          activity.issue ?? activity.project ?? localize(LABELS[input.locale].unassigned, input.locale, profile.noDiacritics),
        ]), input.excel);
  }

  if (input.audience === 'daily' && allActivities.length === 0) warnings.push(`No included work found. Sources checked: ${repo.listSources(profile.id).map((source) => source.type).join(', ') || 'none'}.`);
  const id = repo.saveReport({
    profileId: profile.id, selectionId: selection.id, audience: input.audience, locale: input.locale,
    format: input.format, activityRevisions, windowStart: selection.windowStart, windowEnd: selection.windowEnd,
    templateVersion: TEMPLATE_VERSION, content,
  });
  const report = repo.getReport(profile.id, id);
  if (!report) throw new Error('Report could not be saved');
  return { ...report, warnings };
}

export function finalizeDaily(repo: Repository, profile: Profile, selectionId: string): Profile {
  const selection = repo.requireSelection(selectionId, profile.id);
  const report = generateReport(repo, profile, { selectionId, audience: 'daily', locale: profile.locale, format: 'json' });
  repo.db.prepare('UPDATE reports SET finalized_at=? WHERE id=?').run(repo.clock(), report.id);
  const updated = repo.updateProfile(profile.id, { checkpoint: selection.windowEnd });
  repo.audit(profile.id, 'profile', profile.id, 'checkpoint', profile.checkpoint, selection.windowEnd, 'User explicitly finalized daily checkpoint');
  return updated;
}
