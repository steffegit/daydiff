import type { Activity, Evidence, ProviderId, ReviewExclusion } from '../contracts.js';

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function providerScopeMatches(exclusion: ReviewExclusion, providerId: ProviderId | null): boolean {
  if (!exclusion.providerId) return true;
  return providerId !== null && exclusion.providerId === providerId;
}

export function activityExcludedByRules(activity: Activity, exclusions: ReviewExclusion[]): boolean {
  const project = normalize(activity.project);
  const client = normalize(activity.client);
  for (const exclusion of exclusions) {
    if (exclusion.providerId) continue;
    const value = normalize(exclusion.value);
    if (!value) continue;
    if (exclusion.kind === 'project' && project && project === value) return true;
    if (exclusion.kind === 'client' && client && client === value) return true;
  }
  return false;
}

export function evidenceExcludedByRules(
  evidence: Evidence,
  activity: Activity | null,
  exclusions: ReviewExclusion[],
  providerId: ProviderId | null,
): boolean {
  const evidenceProject = normalize(evidence.project);
  const activityProject = normalize(activity?.project);
  const activityClient = normalize(activity?.client);
  const evidenceId = normalize(evidence.id);
  const nativeId = normalize(evidence.nativeId);
  for (const exclusion of exclusions) {
    if (!providerScopeMatches(exclusion, providerId)) continue;
    const value = normalize(exclusion.value);
    if (!value) continue;
    if (exclusion.kind === 'project') {
      if ((evidenceProject && evidenceProject === value) || (activityProject && activityProject === value)) return true;
    } else if (exclusion.kind === 'client') {
      if (activityClient && activityClient === value) return true;
    } else if (exclusion.kind === 'thread') {
      if (evidenceId === value || nativeId === value) return true;
    } else if (exclusion.kind === 'evidence') {
      if (evidenceId === value) return true;
    }
  }
  return false;
}

export function isExclusionKind(value: string): value is ReviewExclusion['kind'] {
  return value === 'project' || value === 'client' || value === 'thread' || value === 'evidence';
}
