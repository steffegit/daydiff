import type { Activity, NeedItem, ReviewState } from '../../contracts.js';
import { api } from '../api.js';

/** Whether accepting the item needs no further input from the user. */
export function hasSuggestion(need: NeedItem): boolean {
  // Agent proposals are accepted one at a time, never with "Accept all".
  if (need.basis === 'ai' || need.kind === 'rule') return false;
  if (need.kind === 'time') return need.seconds !== null && need.seconds > 0;
  if (need.kind === 'issue') return need.issue !== null;
  return need.kind === 'gap';
}

/** What "accept" does for each kind. Returns evidence to add to the selection, if any. */
export async function acceptNeed(state: ReviewState, need: NeedItem, value?: { seconds?: number; issue?: string }): Promise<string[]> {
  const profileId = state.profile.id;
  const activity: Activity | undefined = state.activities.find((item) => item.id === need.activityId);
  if (need.kind === 'time' && activity) {
    const entries = activity.timeEntries.filter((entry) => need.entryIds.includes(entry.id));
    if (value?.seconds !== undefined) {
      // One chosen duration goes on the first open entry; the rest keep their proposal.
      const [first] = entries;
      await api(`/api/activity/${activity.id}/time`, {
        method: 'POST', body: {
          profileId, entryId: first?.id, workDate: first?.workDate, confirmedSeconds: value.seconds,
          startAt: first?.startAt ?? null, billability: first?.billability,
        },
      });
      return [];
    }
    for (const entry of entries) {
      if (!entry.proposedSeconds) continue;
      await api(`/api/activity/${activity.id}/time`, {
        method: 'POST', body: {
          profileId, entryId: entry.id, workDate: entry.workDate, confirmedSeconds: entry.proposedSeconds,
          startAt: entry.startAt, billability: entry.billability,
        },
      });
    }
    return [];
  }
  if (need.kind === 'issue' && activity) {
    const issue = (value?.issue ?? need.issue ?? '').trim().toUpperCase();
    if (!issue) return [];
    await api(`/api/activity/${activity.id}`, { method: 'PATCH', body: { profileId, changes: { issue } } });
    return [];
  }
  if (need.kind === 'title' && activity && need.suggestedTitle) {
    await api(`/api/activity/${activity.id}`, { method: 'PATCH', body: { profileId, changes: { title: need.suggestedTitle } } });
    return [];
  }
  if (need.kind === 'rule' && need.rule) {
    await api('/api/rules', { method: 'POST', body: { profileId, workspace: need.rule.workspace, label: need.rule.label, projectId: need.rule.projectId } });
    return [];
  }
  if (need.kind === 'gap' && need.evidenceId) return [need.evidenceId];
  return [];
}
