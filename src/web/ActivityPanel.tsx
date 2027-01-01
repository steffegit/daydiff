import { useEffect, useMemo, useState } from 'react';
import type { Activity, ActivityStatus, Billability, Profile, ReviewState, TimeEntry } from '../contracts.js';
import { api } from './api.js';
import { formatDuration, formatLocal, formatLocalTime, zonedTimeToIso } from './time.js';

const STATUSES: ActivityStatus[] = ['discussed', 'investigated', 'drafted', 'implemented', 'verified', 'delivered', 'blocked', 'unknown'];
const BILLABILITY: Billability[] = ['UNDECIDED', 'BILLABLE', 'NONBILLABLE'];

interface PanelProps {
  state: ReviewState;
  selectedIds: Set<string>;
  date: string;
  busy: boolean;
  onChanged: (extraEvidenceIds?: string[]) => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

function DayTape({ state, selectedIds }: { state: ReviewState; selectedIds: Set<string> }) {
  const included = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selectedIds.has(evidence.id)));
  const entries = included.flatMap((activity) => activity.timeEntries.filter((entry) => (entry.confirmedSeconds ?? 0) > 0).map((entry) => ({ activity, entry })));
  const total = entries.reduce((sum, item) => sum + (item.entry.confirmedSeconds ?? 0), 0);
  const palette = ['#6e8fff', '#49b6a5', '#d3a15f', '#a78bfa', '#7f8ea3'];
  return (
    <div className="day-tape-wrap">
      <div className="tape-heading">
        <span>Confirmed work · {formatDuration(total)}</span>
        <span className="tape-observed">Observed estimate: {formatDuration(state.summary.observedSeconds)}</span>
      </div>
      <div className="day-tape" role="img" aria-label={`${formatDuration(total)} confirmed across ${included.length} activities`}>
        {total === 0 && <span className="tape-empty">No confirmed time yet — confirm actual minutes on an activity.</span>}
        {entries.map((item, index) => (
          <span key={item.entry.id} className="tape-segment" title={`${item.activity.title}: ${formatDuration(item.entry.confirmedSeconds)}`}
            style={{ width: `${((item.entry.confirmedSeconds ?? 0) / total) * 100}%`, background: palette[index % palette.length] }} />
        ))}
      </div>
      <div className="tape-legend">
        {entries.map((item, index) => (
          <span key={item.entry.id}><i style={{ background: palette[index % palette.length] }} />{item.activity.issue ?? item.activity.project ?? 'Unmatched'} · {formatDuration(item.entry.confirmedSeconds)}</span>
        ))}
      </div>
    </div>
  );
}

type ActivityWithMerge = Activity & { mergeOptions?: Array<{ id: string; title: string; issue: string | null }> };

function ActivityCard({ activity, profile, date, busy, onChanged, onError, onToast }: {
  activity: ActivityWithMerge; profile: Profile; date: string; busy: boolean; onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({
    title: activity.title, status: activity.status, project: activity.project ?? '', client: activity.client ?? '',
    issue: activity.issue ?? '', context: activity.context ?? '', blocker: activity.blocker ?? '',
    private: activity.private, excluded: activity.excluded,
  });
  const [splitIds, setSplitIds] = useState<Set<string>>(new Set());
  const [splitTitle, setSplitTitle] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [entries, setEntries] = useState<TimeEntry[]>(activity.timeEntries);
  const [entryId, setEntryId] = useState(activity.timeEntries[0]?.id ?? '');
  const [minutes, setMinutes] = useState('');
  const [workDate, setWorkDate] = useState(date);
  const [startTime, setStartTime] = useState('');
  const [billability, setBillability] = useState<Billability>('UNDECIDED');
  const [localBusy, setLocalBusy] = useState(false);

  useEffect(() => {
    setDraft({
      title: activity.title, status: activity.status, project: activity.project ?? '', client: activity.client ?? '',
      issue: activity.issue ?? '', context: activity.context ?? '', blocker: activity.blocker ?? '',
      private: activity.private, excluded: activity.excluded,
    });
    setEntries(activity.timeEntries);
    setSplitIds(new Set());
    setSplitTitle('');
    setEntryId((current) => activity.timeEntries.some((entry) => entry.id === current) ? current : activity.timeEntries[0]?.id ?? '');
  }, [activity.id, activity.revision]);

  useEffect(() => {
    const selected = activity.timeEntries.find((entry) => entry.id === entryId) ?? activity.timeEntries[0];
    if (!selected) { setMinutes(''); setWorkDate(date); setStartTime(''); setBillability('UNDECIDED'); return; }
    setMinutes(selected.confirmedSeconds !== null ? String(selected.confirmedSeconds / 60) : selected.proposedSeconds !== null ? String(Math.round(selected.proposedSeconds / 60)) : '');
    setWorkDate(selected.workDate);
    setStartTime(selected.startAt ? formatLocalTime(selected.startAt, profile.timezone) : '');
    setBillability(selected.billability);
  }, [entryId, activity.revision, activity.timeEntries, date, profile.timezone]);

  const run = async (action: () => Promise<void>, success: string): Promise<void> => {
    setLocalBusy(true);
    try { await action(); onToast(success); }
    catch (error) { onError(error instanceof Error ? error.message : 'Action failed'); }
    finally { setLocalBusy(false); }
  };

  const saveEdits = (): Promise<void> => run(async () => {
    await api(`/api/activity/${activity.id}`, {
      method: 'PATCH', body: {
        profileId: profile.id, changes: {
          ...draft, project: draft.project || null, client: draft.client || null, issue: draft.issue || null,
          context: draft.context || null, blocker: draft.blocker || null,
        },
      },
    });
    setEditing(false);
    await onChanged();
  }, 'Activity saved; affected outputs are now stale.');

  const confirmTime = (): Promise<void> => run(async () => {
    const numeric = Number(minutes);
    if (!Number.isFinite(numeric) || numeric < 0) throw new Error('Enter actual minutes as a non-negative number');
    const confirmedSeconds = Math.round(numeric * 60);
    const startAt = startTime ? zonedTimeToIso(workDate, startTime, profile.timezone) : null;
    await api(`/api/activity/${activity.id}/time`, {
      method: 'POST', body: {
        profileId: profile.id, entryId: entryId || undefined, workDate, confirmedSeconds, startAt, billability,
      },
    });
    await onChanged();
  }, 'Actual time confirmed. Proposed and confirmed values are stored separately.');

  const singleThread = activity.evidence.length === 1 && (activity.evidence[0]?.metadata.parts?.length ?? 0) > 1;
  const splitPartOptions = singleThread ? activity.evidence[0]?.metadata.parts ?? [] : [];

  const split = (): Promise<void> => run(async () => {
    const created = await api<Activity>(`/api/activity/${activity.id}/split`, {
      method: 'POST', body: singleThread
        ? { profileId: profile.id, partIds: [...splitIds], title: splitTitle }
        : { profileId: profile.id, evidenceIds: [...splitIds], title: splitTitle },
    });
    await onChanged(created.evidence.map((evidence) => evidence.id));
  }, 'Evidence split into a separate activity.');

  const merge = (): Promise<void> => run(async () => {
    if (!mergeTarget) throw new Error('Choose a target activity to merge into');
    await api('/api/activity/merge', {
      method: 'POST', body: { profileId: profile.id, targetId: mergeTarget, sourceId: activity.id },
    });
    await onChanged();
  }, 'Activities merged; evidence links preserved.');

  const evidenceParts = activity.evidence;
  const splitValid = splitIds.size > 0 && splitIds.size < (singleThread ? splitPartOptions.length : evidenceParts.length);
  const confirmedTotal = entries.reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  const proposedTotal = entries.reduce((sum, entry) => sum + (entry.proposedSeconds ?? 0), 0);

  return (
    <article className="activity-card" data-activity-id={activity.id}>
      <header className="activity-head">
        <div className="activity-title-row">
          <span className={`status-dot status-${activity.status}`} aria-hidden="true" />
          <h3>{activity.title}</h3>
        </div>
        <div className="activity-meta">
          <div className="activity-badges">
            <span className={`status-badge status-${activity.status}`}>{activity.status}</span>
            {activity.issue ? <span className="issue-chip">{activity.issue}</span> : <span className="unmatched-chip">No ticket · unmatched</span>}
            {activity.project && <span className="project-chip">{activity.project}</span>}
            {activity.private && <span className="pinned-label">Private</span>}
          </div>
          <span className="revision">rev {activity.revision}</span>
        </div>
      </header>

      <p className="confidence-line"><strong>Why grouped:</strong> {activity.confidenceReason}</p>

      {(activity.context || activity.blocker) && (
        <div className="activity-notes">
          {activity.context && <p className="context-line"><strong>Context:</strong> {activity.context}</p>}
          {activity.blocker && <p className="blocker-line"><strong>Blocker:</strong> {activity.blocker}</p>}
        </div>
      )}

      <div className="activity-section evidence-section">
        <div className="evidence-chips">
          {evidenceParts.length === 0 && <span className="micro-copy">No evidence linked.</span>}
          {evidenceParts.map((evidence) => (
            <details key={evidence.id} className="evidence-chip">
              <summary>{evidence.title} <span>{evidence.issue ?? 'no issue'}</span></summary>
              <p>{evidence.excerpt}</p>
              <code>{evidence.id} · {evidence.locator}</code>
            </details>
          ))}
        </div>
      </div>

      <div className="activity-section time-block">
        <div className="time-totals">
          <div><span className="label">Confirmed</span><strong>{formatDuration(confirmedTotal)}</strong></div>
          <div><span className="label">Proposed only</span><strong>{proposedTotal > 0 ? formatDuration(proposedTotal) : 'none'}</strong></div>
          {entries.some((entry) => entry.overlapState !== 'NONE') && (
            <div><span className="label">Overlap check</span><strong>{entries.some((entry) => entry.overlapState === 'UNRESOLVED') ? 'Needs assignment' : 'Duration only'}</strong></div>
          )}
        </div>
        {entries.length > 0 && (
          <details className="time-entries">
            <summary>Time entries · {entries.length}</summary>
            <ul className="time-entry-list">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <span>{entry.workDate} · {entry.origin}</span>
                  <span>proposed {formatDuration(entry.proposedSeconds)} · confirmed {entry.confirmedSeconds === null ? 'not confirmed' : formatDuration(entry.confirmedSeconds)}</span>
                  <span className={`bill-${entry.billability.toLowerCase()}`}>{entry.billability}</span>
                  {entry.startAt && <span>{formatLocal(entry.startAt, profile.timezone)}</span>}
                  {entry.overlapState !== 'NONE' && <span className="warn-text">{entry.overlapState === 'UNRESOLVED' ? 'overlap unresolved' : 'duration-only, overlap unknown'}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
        <details className="time-editor">
          <summary>Confirm or adjust time</summary>
          <form className="time-form" onSubmit={(event) => { event.preventDefault(); void confirmTime(); }}>
            <div className="field-row">
              {entries.length > 1 && (
                <label>Time entry
                  <select value={entryId} onChange={(event) => setEntryId(event.target.value)}>
                    {entries.map((entry, index) => <option key={entry.id} value={entry.id}>Entry {index + 1} · {entry.workDate} · {entry.origin}</option>)}
                  </select>
                </label>
              )}
              <label>Actual minutes
                <input aria-label="Actual minutes" type="number" min="0" step="0.5" value={minutes} placeholder="e.g. 45" onChange={(event) => setMinutes(event.target.value)} />
              </label>
              <label>Work date
                <input type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} />
              </label>
              <label>Start (optional)
                <input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              </label>
              <label>Billability
                <select value={billability} onChange={(event) => setBillability(event.target.value as Billability)}>
                  {BILLABILITY.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
            </div>
            <button type="submit" className="secondary-button" disabled={localBusy || busy}>Confirm actual time</button>
          </form>
        </details>
      </div>

      <div className="card-actions activity-actions">
        <button type="button" className="text-button" onClick={() => setEditing((value) => !value)} aria-expanded={editing}>
          {editing ? 'Close editor' : 'Edit title, outcome & details'}
        </button>
        {(evidenceParts.length > 1 || singleThread) && <span className="hint">Split or merge below when one thread covers several topics.</span>}
      </div>

      {editing && (
        <form className="edit-form" onSubmit={(event) => { event.preventDefault(); void saveEdits(); }}>
          <label className="span-2">Title
            <input required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <label>Outcome status
            <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as ActivityStatus })}>
              {STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
          <label>Issue
            <input value={draft.issue} placeholder="e.g. APP-42" onChange={(event) => setDraft({ ...draft, issue: event.target.value })} />
          </label>
          <label>Project
            <input value={draft.project} onChange={(event) => setDraft({ ...draft, project: event.target.value })} />
          </label>
          <label>Client
            <input value={draft.client} onChange={(event) => setDraft({ ...draft, client: event.target.value })} />
          </label>
          <label className="span-2">Context / next step
            <textarea rows={2} value={draft.context} onChange={(event) => setDraft({ ...draft, context: event.target.value })} />
          </label>
          <label className="span-2">Blocker
            <textarea rows={2} value={draft.blocker} onChange={(event) => setDraft({ ...draft, blocker: event.target.value })} />
          </label>
          <label className="inline-check"><input type="checkbox" checked={draft.private} onChange={(event) => setDraft({ ...draft, private: event.target.checked })} /> Mark private (hide from all outputs)</label>
          <label className="inline-check"><input type="checkbox" checked={draft.excluded} onChange={(event) => setDraft({ ...draft, excluded: event.target.checked })} /> Exclude from review</label>
          <div className="form-actions span-2">
            <button type="submit" className="primary-button" disabled={localBusy || busy}>Save changes</button>
            <span className="micro-copy">Original inferred values stay stored for audit.</span>
          </div>
        </form>
      )}

      {(evidenceParts.length > 1 || singleThread) && (
        <details className="split-merge">
          <summary>Split or merge this activity</summary>
          <div className="split-grid">
            <fieldset>
              <legend>{singleThread ? 'Move selected excerpts into a new activity' : 'Move evidence into a new activity'}</legend>
              {singleThread && splitPartOptions.map((part) => (
                <label key={part.id} className="inline-check">
                  <input type="checkbox" checked={splitIds.has(part.id)} onChange={(event) => {
                    setSplitIds((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(part.id); else next.delete(part.id);
                      return next;
                    });
                  }} />
                  <span><strong>{part.actor}</strong> · {part.text.slice(0, 90)}{part.text.length > 90 ? '…' : ''}</span>
                </label>
              ))}
              {!singleThread && evidenceParts.map((evidence) => (
                <label key={evidence.id} className="inline-check">
                  <input type="checkbox" checked={splitIds.has(evidence.id)} onChange={(event) => {
                    setSplitIds((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(evidence.id); else next.delete(evidence.id);
                      return next;
                    });
                  }} />
                  {evidence.title}
                </label>
              ))}
              <input aria-label="New activity title" placeholder="New activity title" value={splitTitle} onChange={(event) => setSplitTitle(event.target.value)} />
              <button type="button" className="secondary-button" disabled={!splitValid || localBusy} onClick={() => { void split(); }}>
                {singleThread ? 'Split selected excerpts' : 'Split selected evidence'}
              </button>
            </fieldset>
            <fieldset>
              <legend>Merge this activity into another</legend>
              <select aria-label="Merge target" value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}>
                <option value="">Choose target…</option>
                {activity.mergeOptions?.filter((option) => option.id !== activity.id).map((option) => <option key={option.id} value={option.id}>{option.title} ({option.issue ?? 'no ticket'})</option>)}
              </select>
              <button type="button" className="secondary-button" disabled={!mergeTarget || localBusy} onClick={() => { void merge(); }}>Merge into target</button>
              <p className="micro-copy">Conflicting clients prevent merging. Evidence stays linked to its source.</p>
            </fieldset>
          </div>
        </details>
      )}
    </article>
  );
}

function ManualAdd({ profileId, date, onChanged, onError, onToast }: {
  profileId: string; date: string; onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', project: '', client: '', issue: '', status: 'discussed' as ActivityStatus, minutes: '', workDate: date });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm((current) => ({ ...current, workDate: date })); }, [date]);
  const submit = async (): Promise<void> => {
    setBusy(true);
    try {
      const numeric = form.minutes === '' ? null : Number(form.minutes);
      if (numeric !== null && (!Number.isFinite(numeric) || numeric < 0)) throw new Error('Minutes must be non-negative');
      const created = await api<Activity>('/api/activity', {
        method: 'POST', body: {
          profileId, title: form.title, project: form.project || null, client: form.client || null,
          issue: form.issue || null, status: form.status, workDate: form.workDate,
          confirmedSeconds: numeric === null ? null : Math.round(numeric * 60),
        },
      });
      setForm({ title: '', project: '', client: '', issue: '', status: 'discussed', minutes: '', workDate: form.workDate });
      setOpen(false);
      await onChanged(created.evidence.map((evidence) => evidence.id));
      onToast('Manual activity added to the reviewed set.');
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not add activity'); }
    finally { setBusy(false); }
  };
  return (
    <div className="manual-add">
      <button type="button" className="secondary-button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? 'Close manual entry' : '+ Add offline work manually'}
      </button>
      {open && (
        <form className="manual-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label className="span-2">What did you work on?
            <input required placeholder="e.g. Reviewed the supplier checklist offline" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          </label>
          <label>Outcome
            <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as ActivityStatus })}>
              {STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
          <label>Minutes (optional)
            <input type="number" min="0" step="0.5" value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })} />
          </label>
          <label>Work date
            <input type="date" value={form.workDate} onChange={(event) => setForm({ ...form, workDate: event.target.value })} />
          </label>
          <label>Project
            <input value={form.project} onChange={(event) => setForm({ ...form, project: event.target.value })} />
          </label>
          <label>Issue (optional)
            <input value={form.issue} onChange={(event) => setForm({ ...form, issue: event.target.value })} />
          </label>
          <label>Client (optional)
            <input value={form.client} onChange={(event) => setForm({ ...form, client: event.target.value })} />
          </label>
          <div className="form-actions span-2"><button className="primary-button" type="submit" disabled={busy}>Add activity</button></div>
        </form>
      )}
    </div>
  );
}

export function ActivityPanel({ state, selectedIds, date, busy, onChanged, onError, onToast }: PanelProps) {
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const included = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selected.has(evidence.id)));
  const excluded = state.activities.filter((activity) => activity.excluded || activity.private);
  const mergeOptions = included.map((activity) => ({ id: activity.id, title: activity.title, issue: activity.issue }));
  const summary = state.summary;
  return (
    <section className="panel activities-panel" aria-labelledby="activities-heading">
      <div className="panel-heading">
        <div>
          <p className="step-label">Review</p>
          <h2 id="activities-heading">Day review</h2>
        </div>
        <span className="count-chip">{included.length} included</span>
      </div>
      <DayTape state={state} selectedIds={selectedIds} />
      <dl className="summary-strip summary-strip-flat">
        <div className="summary-metric"><dt>Selected items</dt><dd>{summary.selectedThreads}</dd></div>
        <div className="summary-metric"><dt>Confirmed time</dt><dd>{formatDuration(summary.confirmedSeconds)}</dd></div>
        <div className={`summary-metric${summary.unresolvedOverlapSeconds > 0 ? ' has-warning' : ''}`}><dt>Overlaps</dt><dd>{formatDuration(summary.unresolvedOverlapSeconds)}</dd></div>
        <div className={`summary-metric${summary.unmatchedIssues > 0 ? ' has-warning' : ''}`}><dt>Unmatched</dt><dd>{summary.unmatchedIssues}</dd></div>
        <div className="summary-metric"><dt>Missing evidence</dt><dd>{summary.missingEvidence}</dd></div>
      </dl>
      {state.warnings.length > 0 && (
        <div className="warning-stack" role="status">
          {state.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      )}
      {state.missedItems.length > 0 && (
        <div className="missed-queue">
          <strong>Missed-items queue ({state.missedItems.length})</strong>
          <p>Late evidence arrived before the finalized checkpoint. It is visible here but excluded from the current daily.</p>
          <ul>{state.missedItems.map((item) => <li key={item.id}>{item.title} · {formatLocal(item.timestamp, state.profile.timezone)}</li>)}</ul>
        </div>
      )}
      <div className="activity-list">
        {included.length === 0 && (
          <div className="empty-state">
            <strong>No reviewed work yet.</strong>
            <p>Select evidence on the left, change the date, or add offline work manually. Nothing is generated from an empty day.</p>
          </div>
        )}
        {included.map((activity) => (
          <ActivityCard key={activity.id} activity={{ ...activity, mergeOptions }} profile={state.profile} date={date} busy={busy}
            onChanged={onChanged} onError={onError} onToast={onToast} />
        ))}
      </div>
      {excluded.length > 0 && (
        <div className="excluded-block">
          <h3>Excluded & private</h3>
          {excluded.map((activity) => (
            <div key={activity.id} className="excluded-row">
              <div><strong>{activity.title}</strong><span>{activity.issue ? `${activity.issue} · ` : ''}{activity.confidenceReason}</span></div>
              {activity.private && activity.excluded
                ? <span className="pinned-label">Pinned exclusion</span>
                : <button type="button" className="text-button" disabled={busy} onClick={async () => {
                  try { await api(`/api/activity/${activity.id}`, { method: 'PATCH', body: { profileId: state.profile.id, changes: { excluded: false, private: false } } }); await onChanged(); }
                  catch (error) { onError(error instanceof Error ? error.message : 'Could not restore activity'); }
                }}>Restore to review</button>}
            </div>
          ))}
        </div>
      )}
      <ManualAdd profileId={state.profile.id} date={date} onChanged={onChanged} onError={onError} onToast={onToast} />
    </section>
  );
}
