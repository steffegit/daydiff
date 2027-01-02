import type { ReactNode } from 'react';
import type { Evidence, ReviewState } from '../../contracts.js';
import { formatCompactDuration } from '../time.js';

/** Evidence the review can never include: hidden/disconnected sources, private or excluded activities, exclusion rules. */
export function pinnedEvidenceIds(state: ReviewState): Set<string> {
  const sources = new Map(state.sources.map((source) => [source.id, source]));
  const pinned = new Set(state.excludedEvidenceIds ?? []);
  for (const activity of state.activities) {
    if (activity.excluded || activity.private) for (const evidence of activity.evidence) pinned.add(evidence.id);
  }
  for (const evidence of state.threads) {
    const source = sources.get(evidence.sourceId);
    if (source?.hidden || source?.enabled === false) pinned.add(evidence.id);
  }
  return pinned;
}

export function fileName(locator: string): string {
  const path = locator.split('#')[0] ?? locator;
  return path.split(/[\\/]/).pop() ?? path;
}

/** How long a piece of evidence lasted, when it says. */
export function evidenceDuration(evidence: Evidence): string | null {
  if (evidence.endTimestamp) {
    const seconds = (new Date(evidence.endTimestamp).getTime() - new Date(evidence.timestamp).getTime()) / 1000;
    if (seconds > 0) return formatCompactDuration(seconds);
  }
  if (typeof evidence.metadata.minutes === 'number') return formatCompactDuration(evidence.metadata.minutes * 60);
  return null;
}

export function SectionHeading({ id, title, meta, children }: { id?: string; title: string; meta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 pb-1">
      <h2 id={id} className="text-[13px] font-semibold">{title}</h2>
      {meta}
      <span className="flex-1" />
      {children}
    </div>
  );
}
