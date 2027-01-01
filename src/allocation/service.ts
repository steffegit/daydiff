import { Decimal } from 'decimal.js';
import type { Activity, Allocation, PolicyDocument, PolicyProject, Profile, SuggestedTreatment, TimeEntry } from '../contracts.js';
import type { Repository } from '../index/repository.js';
import { stableId } from '../util/id.js';

export interface AllocationLine {
  seconds: number;
  phase?: string | null;
  workType?: string | null;
}

interface Classification {
  suggestion: SuggestedTreatment;
  rationale: string;
  projectConfig: PolicyProject | null;
  policy: PolicyDocument | null;
  costCenter: string | null;
  budgetCategory: string | null;
  phase: string | null;
  workType: string | null;
  currency: string | null;
  estimatedCost: string | null;
}

function classify(policy: PolicyDocument | null, activity: Activity, workDate: string, line: AllocationLine): Classification {
  if (!policy) {
    return {
      suggestion: 'UNCLASSIFIED', rationale: 'No configured policy; entry remains unclassified', projectConfig: null,
      policy: null, costCenter: null, budgetCategory: null, phase: line.phase ?? null, workType: line.workType ?? null,
      currency: null, estimatedCost: null,
    };
  }
  const projectConfig = policy.projects.find((project) => project.name === activity.project) ?? null;
  const costCenter = projectConfig?.costCenter ?? null;
  const budgetCategory = projectConfig?.budgetCategory ?? null;
  const phase = line.phase ?? projectConfig?.phase ?? null;
  const workType = line.workType ?? activity.status;
  const currency = projectConfig?.currency ?? null;
  const outsideWindow = workDate < policy.effectiveFrom || (policy.effectiveTo !== undefined && workDate > policy.effectiveTo);
  let estimatedCost: string | null = null;
  let costReason = '';
  if (projectConfig?.hourlyCostRate && projectConfig.currency) {
    estimatedCost = new Decimal(line.seconds).times(projectConfig.hourlyCostRate).dividedBy(3600).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  } else {
    costReason = projectConfig?.hourlyCostRate ? ' Currency is missing; cost is unknown.' : ' Cost rate is missing; cost is unknown.';
  }
  const base = {
    projectConfig, policy, costCenter, budgetCategory, phase, workType, currency, estimatedCost,
  };
  if (!activity.project || !projectConfig) {
    return { ...base, suggestion: 'UNCLASSIFIED', rationale: `Unknown project or project is not in policy ${policy.version}; review required.${costReason}` };
  }
  if (outsideWindow) {
    return { ...base, suggestion: 'UNCLASSIFIED', rationale: `Work date ${workDate} is outside policy ${policy.version} effective window; review required.${costReason}` };
  }
  const applicable = policy.rules.filter((rule) => {
    if (rule.project !== activity.project) return false;
    if (rule.from && workDate < rule.from) return false;
    if (rule.to && workDate > rule.to) return false;
    if (rule.phase && rule.phase !== phase) return false;
    if (rule.workType && rule.workType !== workType) return false;
    if (rule.activityPattern) {
      try {
        if (!new RegExp(rule.activityPattern, 'i').test(`${activity.title} ${activity.context ?? ''}`)) return false;
      } catch {
        return false;
      }
    }
    return true;
  });
  const exclusions = applicable.filter((rule) => rule.exclude);
  if (exclusions.length > 0) {
    const rule = exclusions[0];
    return {
      ...base,
      suggestion: 'UNCLASSIFIED',
      rationale: `Explicit exclusion rule (${policy.version}): ${rule?.rationale ?? 'excluded activity'} Review required.${costReason}`,
      costCenter: rule?.costCenter ?? costCenter,
      budgetCategory: rule?.budgetCategory ?? budgetCategory,
    };
  }
  const positive = applicable.filter((rule) => !rule.exclude && rule.suggestion);
  const suggestions = new Set(positive.map((rule) => rule.suggestion));
  if (suggestions.size > 1) {
    return { ...base, suggestion: 'UNCLASSIFIED', rationale: `Conflicting policy rules in ${policy.version}; review required.${costReason}` };
  }
  const rule = positive[0];
  if (!rule?.suggestion) {
    return {
      ...base,
      suggestion: 'UNCLASSIFIED',
      rationale: `No matching rule in policy ${policy.version} for project, phase and activity; review required.${costReason}`,
    };
  }
  return {
    ...base,
    suggestion: rule.suggestion,
    rationale: `Matched rule in ${policy.version}: ${rule.rationale} (reviewer ${policy.reviewer}; source ${policy.sourceReference}).${costReason}`,
    costCenter: rule.costCenter ?? costCenter,
    budgetCategory: rule.budgetCategory ?? budgetCategory,
    phase: rule.phase ?? phase,
    workType: rule.workType ?? workType,
  };
}

function buildAllocation(profileId: string, activity: Activity, entry: TimeEntry, policy: PolicyDocument | null, seconds: number, line: AllocationLine, id: string, parentId: string | null): Allocation {
  const result = classify(policy, activity, entry.workDate, line);
  return {
    id, profileId, timeEntryId: entry.id, parentId, entity: result.policy?.entity ?? null,
    project: activity.project, costCenter: result.costCenter, workType: result.workType, phase: result.phase,
    seconds, billability: entry.billability, budgetCategory: result.budgetCategory,
    policyVersion: result.policy?.version ?? null, suggestion: result.suggestion, reviewState: 'PENDING_REVIEW',
    rationale: result.rationale, approvedTreatment: null, currency: result.currency,
    estimatedCost: result.estimatedCost, evidenceRefs: activity.evidence.map((item) => item.id).sort(),
  };
}

export function syncAllocations(repo: Repository, profileId: string): Allocation[] {
  const profile = repo.requireProfile(profileId);
  const policy = repo.latestPolicy(profileId);
  const existing = repo.listAllocations(profileId);
  const childrenByParent = new Map<string, Allocation[]>();
  for (const item of existing) {
    if (item.parentId) {
      const list = childrenByParent.get(item.parentId) ?? [];
      list.push(item);
      childrenByParent.set(item.parentId, list);
    }
  }
  const manualLines = new Map<string, AllocationLine[]>();
  for (const item of existing) {
    if (item.parentId) continue;
    const children = childrenByParent.get(item.id);
    if (children?.length) {
      manualLines.set(item.timeEntryId, [
        { seconds: item.seconds, phase: item.phase, workType: item.workType },
        ...children.sort((a, b) => a.id.localeCompare(b.id)).map((child) => ({ seconds: child.seconds, phase: child.phase, workType: child.workType })),
      ]);
    }
  }
  const allocations: Allocation[] = [];
  const activities = repo.listActivities(profileId).filter((activity) => !activity.excluded);
  for (const activity of activities) {
    for (const entry of activity.timeEntries) {
      if (!entry.confirmedSeconds || entry.confirmedSeconds <= 0) continue;
      const baseId = stableId('alloc', profileId, entry.id);
      const lines = manualLines.get(entry.id);
      if (lines && lines.reduce((sum, line) => sum + line.seconds, 0) === entry.confirmedSeconds) {
        const [first, ...rest] = lines;
        if (!first) continue;
        allocations.push(buildAllocation(profileId, activity, entry, policy, first.seconds, first, baseId, null));
        rest.forEach((line, index) => {
          allocations.push(buildAllocation(profileId, activity, entry, policy, line.seconds, line, stableId('alloc', profileId, entry.id, 'line', String(index + 1)), baseId));
        });
      } else {
        allocations.push(buildAllocation(profileId, activity, entry, policy, entry.confirmedSeconds, { seconds: entry.confirmedSeconds }, baseId, null));
      }
    }
  }
  repo.replaceAllocations(profileId, allocations);
  return listAllocationsDetailed(repo, profileId);
}

export function listAllocationsDetailed(repo: Repository, profileId: string): Allocation[] {
  const allocations = repo.listAllocations(profileId);
  const entries = new Map<string, { entry: TimeEntry; activity: Activity }>();
  for (const activity of repo.listActivities(profileId)) {
    for (const entry of activity.timeEntries) entries.set(entry.id, { entry, activity });
  }
  return allocations.map((allocation) => {
    const found = entries.get(allocation.timeEntryId);
    return {
      ...allocation,
      workDate: found?.entry.workDate,
      activityId: found?.activity.id,
      issue: found?.activity.issue ?? null,
      description: found?.activity.title ?? '',
    };
  });
}

export function splitAllocation(repo: Repository, profileId: string, allocationId: string, lines: AllocationLine[]): Allocation[] {
  const existing = repo.listAllocations(profileId);
  const parent = existing.find((item) => item.id === allocationId);
  if (!parent) throw new Error('Allocation not found in this profile');
  if (parent.parentId) throw new Error('Split the parent allocation line, not a child line');
  if (lines.length < 2) throw new Error('A split requires at least two lines');
  if (lines.some((line) => !Number.isInteger(line.seconds) || line.seconds <= 0)) throw new Error('Each split line needs positive whole seconds');
  const total = lines.reduce((sum, line) => sum + line.seconds, 0);
  if (total !== parent.seconds) throw new Error(`Split lines must reconcile exactly: ${total} != ${parent.seconds} seconds`);
  const activityEntry = repo.listActivities(profileId).flatMap((activity) => activity.timeEntries.map((entry) => ({ activity, entry }))).find((item) => item.entry.id === parent.timeEntryId);
  if (!activityEntry) throw new Error('Time entry for allocation is unavailable');
  const policy = repo.latestPolicy(profileId);
  const children = existing.filter((item) => item.parentId === parent.id);
  for (const child of children) repo.db.prepare('DELETE FROM allocations WHERE id=?').run(child.id);
  const [first, ...rest] = lines;
  if (!first) throw new Error('Missing split line');
  const firstBuilt = buildAllocation(profileId, activityEntry.activity, activityEntry.entry, policy, first.seconds, first, parent.id, null);
  repo.db.prepare(`UPDATE allocations SET entity=?,project=?,cost_center=?,work_type=?,phase=?,seconds=?,billability=?,budget_category=?,policy_version=?,suggestion=?,review_state='PENDING_REVIEW',rationale=?,approved_treatment=NULL,currency=?,estimated_cost=?,evidence_refs=? WHERE id=?`).run(
    firstBuilt.entity, firstBuilt.project, firstBuilt.costCenter, firstBuilt.workType, firstBuilt.phase, firstBuilt.seconds,
    firstBuilt.billability, firstBuilt.budgetCategory, firstBuilt.policyVersion, firstBuilt.suggestion, firstBuilt.rationale,
    firstBuilt.currency, firstBuilt.estimatedCost, JSON.stringify(firstBuilt.evidenceRefs), parent.id,
  );
  rest.forEach((line, index) => {
    const built = buildAllocation(profileId, activityEntry.activity, activityEntry.entry, policy, line.seconds, line, stableId('alloc', profileId, parent.timeEntryId, 'line', String(index + 1)), parent.id);
    repo.db.prepare(`INSERT INTO allocations(id,profile_id,time_entry_id,parent_id,entity,project,cost_center,work_type,phase,seconds,billability,budget_category,policy_version,suggestion,review_state,rationale,approved_treatment,currency,estimated_cost,evidence_refs,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      built.id, profileId, built.timeEntryId, parent.id, built.entity, built.project, built.costCenter, built.workType,
      built.phase, built.seconds, built.billability, built.budgetCategory, built.policyVersion, built.suggestion,
      'PENDING_REVIEW', built.rationale, null, built.currency, built.estimatedCost, JSON.stringify(built.evidenceRefs), repo.clock(),
    );
  });
  repo.markReportsStale(profileId);
  repo.audit(profileId, 'allocation', parent.id, 'split', parent, lines, 'User split allocation line');
  return listAllocationsDetailed(repo, profileId);
}

export function currencyTotals(allocations: Allocation[]): Array<{ currency: string | null; seconds: number; estimatedCost: string | null; missingRate: number }> {
  const groups = new Map<string, { currency: string | null; seconds: number; cost: Decimal.Instance; estimatedCost: string | null; missingRate: number }>();
  for (const item of allocations) {
    const key = item.currency ?? '__unknown__';
    const group = groups.get(key) ?? { currency: item.currency, seconds: 0, cost: new Decimal(0), estimatedCost: null, missingRate: 0 };
    group.seconds += item.seconds;
    if (item.estimatedCost === null) group.missingRate += 1;
    else group.cost = group.cost.plus(item.estimatedCost);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({
    currency: group.currency, seconds: group.seconds,
    estimatedCost: group.currency && (group.missingRate === 0 || !group.cost.isZero()) ? group.cost.toFixed(2) : null,
    missingRate: group.missingRate,
  }));
}

export function previewPolicy(repo: Repository, profile: Profile, document: PolicyDocument): Allocation[] {
  repo.savePolicy(profile.id, document);
  return syncAllocations(repo, profile.id);
}
