import type { Activity, Evidence, ReviewState } from '../../contracts.js';

const PALETTE = ['var(--project-1)', 'var(--project-2)', 'var(--project-3)', 'var(--project-4)', 'var(--project-5)', 'var(--project-6)'];
export const UNASSIGNED_COLOR = 'var(--faint)';

/** Stable colours per project: the project's own colour when set, otherwise a palette slot by name. */
export function projectColorMap(state: ReviewState): Map<string, string> {
  const map = new Map<string, string>();
  const names = new Set<string>();
  for (const project of state.projects) names.add(project.name);
  for (const activity of state.activities) if (activity.project) names.add(activity.project);
  for (const evidence of state.threads) if (evidence.project) names.add(evidence.project);
  let slot = 0;
  for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
    const project = state.projects.find((item) => item.name === name);
    map.set(name, project?.color ?? PALETTE[slot % PALETTE.length] ?? UNASSIGNED_COLOR);
    if (!project?.color) slot += 1;
  }
  return map;
}

/** The activity each evidence item was grouped into, if any. */
export function evidenceActivityMap(activities: Activity[]): Map<string, Activity> {
  const map = new Map<string, Activity>();
  for (const activity of activities) for (const evidence of activity.evidence) if (!map.has(evidence.id)) map.set(evidence.id, activity);
  return map;
}

export function evidenceProject(evidence: Evidence, activities: Map<string, Activity>): string | null {
  return activities.get(evidence.id)?.project ?? evidence.project ?? null;
}
