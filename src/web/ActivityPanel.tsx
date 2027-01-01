import { useEffect, useMemo, useState } from 'react';
import type { Activity, ActivityStatus, Billability, Client, Profile, Project, ReviewState, TimeEntry } from '../contracts.js';
import { api } from './api.js';
import { useI18n } from './i18n.js';
import { formatDuration, formatLocal, formatLocalTime, zonedTimeToIso } from './time.js';
import { ActivityContextFields } from './work/ActivityContextFields.js';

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
  const { t, locale } = useI18n();
  const included = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selectedIds.has(evidence.id)));
  const entries = included.flatMap((activity) => activity.timeEntries.filter((entry) => (entry.confirmedSeconds ?? 0) > 0).map((entry) => ({ activity, entry })));
  const total = entries.reduce((sum, item) => sum + (item.entry.confirmedSeconds ?? 0), 0);
  const palette = ['#6e8fff', '#49b6a5', '#d3a15f', '#a78bfa', '#7f8ea3'];
  return (
    <div className="day-tape-wrap">
      <div className="tape-heading">
        <span>{t('activity.tapeHeading', { duration: formatDuration(total, locale) })}</span>
        <span className="tape-observed">{t('activity.tapeObserved', { duration: formatDuration(state.summary.observedSeconds, locale) })}</span>
      </div>
      <div className="day-tape" role="img" aria-label={t('activity.tapeAria', { duration: formatDuration(total, locale), count: included.length })}>
        {total === 0 && <span className="tape-empty">{t('activity.tapeEmpty')}</span>}
        {entries.map((item, index) => (
          <span key={item.entry.id} className="tape-segment" title={t('activity.tapeLabel', { title: item.activity.title, duration: formatDuration(item.entry.confirmedSeconds, locale) })}
            style={{ width: `${((item.entry.confirmedSeconds ?? 0) / total) * 100}%`, background: palette[index % palette.length] }} />
        ))}
      </div>
      <div className="tape-legend">
        {entries.map((item, index) => (
          <span key={item.entry.id}><i style={{ background: palette[index % palette.length] }} />{item.activity.issue ?? item.activity.project ?? t('activity.unmatched')} · {formatDuration(item.entry.confirmedSeconds, locale)}</span>
        ))}
      </div>
    </div>
  );
}

type ActivityWithMerge = Activity & { mergeOptions?: Array<{ id: string; title: string; issue: string | null }> };

function ActivityCard({ activity, profile, clients, projects, date, busy, onChanged, onError, onToast }: {
  activity: ActivityWithMerge; profile: Profile; clients: Client[]; projects: Project[]; date: string; busy: boolean;
  onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({
    title: activity.title, status: activity.status, project: activity.project ?? '', client: activity.client ?? '',
    clientId: activity.clientId ?? null as string | null, projectId: activity.projectId ?? null as string | null,
    role: activity.role ?? null as string | null,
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
      clientId: activity.clientId ?? null, projectId: activity.projectId ?? null, role: activity.role ?? null,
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
    catch (error) { onError(error instanceof Error ? error.message : t('activity.actionFailed')); }
    finally { setLocalBusy(false); }
  };

  const saveEdits = (): Promise<void> => run(async () => {
    await api(`/api/activity/${activity.id}`, {
      method: 'PATCH', body: {
        profileId: profile.id, changes: {
          ...draft, project: draft.project || null, client: draft.client || null,
          clientId: draft.clientId || null, projectId: draft.projectId || null, role: draft.role || null,
          issue: draft.issue || null, context: draft.context || null, blocker: draft.blocker || null,
        },
      },
    });
    setEditing(false);
    await onChanged();
  }, t('activity.saveToast'));

  const confirmTime = (): Promise<void> => run(async () => {
    const numeric = Number(minutes);
    if (!Number.isFinite(numeric) || numeric < 0) throw new Error(t('activity.minutesError'));
    const confirmedSeconds = Math.round(numeric * 60);
    const startAt = startTime ? zonedTimeToIso(workDate, startTime, profile.timezone) : null;
    await api(`/api/activity/${activity.id}/time`, {
      method: 'POST', body: {
        profileId: profile.id, entryId: entryId || undefined, workDate, confirmedSeconds, startAt, billability,
      },
    });
    await onChanged();
  }, t('activity.timeToast'));

  const singleThread = activity.evidence.length === 1 && (activity.evidence[0]?.metadata.parts?.length ?? 0) > 1;
  const splitPartOptions = singleThread ? activity.evidence[0]?.metadata.parts ?? [] : [];

  const split = (): Promise<void> => run(async () => {
    const created = await api<Activity>(`/api/activity/${activity.id}/split`, {
      method: 'POST', body: singleThread
        ? { profileId: profile.id, partIds: [...splitIds], title: splitTitle }
        : { profileId: profile.id, evidenceIds: [...splitIds], title: splitTitle },
    });
    await onChanged(created.evidence.map((evidence) => evidence.id));
  }, t('activity.splitToast'));

  const merge = (): Promise<void> => run(async () => {
    if (!mergeTarget) throw new Error(t('activity.mergeTargetError'));
    await api('/api/activity/merge', {
      method: 'POST', body: { profileId: profile.id, targetId: mergeTarget, sourceId: activity.id },
    });
    await onChanged();
  }, t('activity.mergeToast'));

  const evidenceParts = activity.evidence;
  const splitValid = splitIds.size > 0 && splitIds.size < (singleThread ? splitPartOptions.length : evidenceParts.length);
  const confirmedTotal = entries.reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  const proposedTotal = entries.reduce((sum, entry) => sum + (entry.proposedSeconds ?? 0), 0);
  const clientEntity = clients.find((client) => client.id === activity.clientId)
    ?? clients.find((client) => client.name.toLowerCase() === activity.client?.toLowerCase());
  const roleLabel = activity.role
    ? (() => { const key = `work.role.${activity.role}` as 'work.role.other'; const translated = t(key); return translated === key ? activity.role : translated; })()
    : null;

  return (
    <article className="activity-card" data-activity-id={activity.id}>
      <header className="activity-head">
        <div className="activity-title-row">
          <span className={`status-dot status-${activity.status}`} aria-hidden="true" />
          <h3>{activity.title}</h3>
        </div>
        <div className="activity-meta">
          <div className="activity-badges">
            <span className={`status-badge status-${activity.status}`}>{t(`status.${activity.status}` as 'status.drafted')}</span>
            {activity.issue ? <span className="issue-chip">{activity.issue}</span> : <span className="unmatched-chip">{t('activity.noTicket')}</span>}
            {activity.client && (
              <span className="client-chip" data-client-id={clientEntity?.id ?? ''}>
                <i style={{ background: clientEntity?.color ?? undefined }} aria-hidden="true" />
                {activity.client}
              </span>
            )}
            {activity.project && <span className="project-chip">{activity.project}</span>}
            {roleLabel && <span className="role-chip">{roleLabel}</span>}
            {activity.private && <span className="pinned-label">{t('activity.private')}</span>}
          </div>
          <span className="revision">{t('activity.revision', { revision: activity.revision })}</span>
        </div>
      </header>

      <p className="confidence-line"><strong>{t('activity.whyGrouped')}</strong> {activity.confidenceReason}</p>

      {(activity.context || activity.blocker) && (
        <div className="activity-notes">
          {activity.context && <p className="context-line"><strong>{t('activity.context')}</strong> {activity.context}</p>}
          {activity.blocker && <p className="blocker-line"><strong>{t('activity.blocker')}</strong> {activity.blocker}</p>}
        </div>
      )}

      <div className="activity-section evidence-section">
        <div className="evidence-chips">
          {evidenceParts.length === 0 && <span className="micro-copy">{t('activity.noEvidence')}</span>}
          {evidenceParts.map((evidence) => (
            <details key={evidence.id} className="evidence-chip">
              <summary>{evidence.title} <span>{evidence.issue ?? t('activity.noIssue')}</span></summary>
              <p>{evidence.excerpt}</p>
              <code>{evidence.id} · {evidence.locator}</code>
            </details>
          ))}
        </div>
      </div>

      <div className="activity-section time-block">
        <div className="time-totals">
          <div><span className="label">{t('activity.confirmed')}</span><strong>{formatDuration(confirmedTotal, locale)}</strong></div>
          <div><span className="label">{t('activity.proposedOnly')}</span><strong>{proposedTotal > 0 ? formatDuration(proposedTotal, locale) : t('common.none')}</strong></div>
          {entries.some((entry) => entry.overlapState !== 'NONE') && (
            <div><span className="label">{t('activity.overlapCheck')}</span><strong>{entries.some((entry) => entry.overlapState === 'UNRESOLVED') ? t('activity.needsAssignment') : t('activity.durationOnly')}</strong></div>
          )}
        </div>
        {entries.length > 0 && (
          <details className="time-entries">
            <summary>{t('activity.timeEntriesSummary', { count: entries.length })}</summary>
            <ul className="time-entry-list">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <span>{entry.workDate} · {entry.origin}</span>
                  <span>{t('activity.proposedConfirmed', { proposed: formatDuration(entry.proposedSeconds, locale), confirmed: entry.confirmedSeconds === null ? t('activity.notConfirmed') : formatDuration(entry.confirmedSeconds, locale) })}</span>
                  <span className={`bill-${entry.billability.toLowerCase()}`}>{t(`billability.${entry.billability}` as 'billability.UNDECIDED')}</span>
                  {entry.startAt && <span>{formatLocal(entry.startAt, profile.timezone, locale)}</span>}
                  {entry.overlapState !== 'NONE' && <span className="warn-text">{entry.overlapState === 'UNRESOLVED' ? t('activity.overlapUnresolved') : t('activity.overlapUnknown')}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
        <details className="time-editor">
          <summary>{t('activity.confirmTime')}</summary>
          <form className="time-form" onSubmit={(event) => { event.preventDefault(); void confirmTime(); }}>
            <div className="field-row">
              {entries.length > 1 && (
                <label>{t('activity.timeEntry')}
                  <select value={entryId} onChange={(event) => setEntryId(event.target.value)}>
                    {entries.map((entry, index) => <option key={entry.id} value={entry.id}>{t('activity.entryOption', { index: index + 1, date: entry.workDate, origin: entry.origin })}</option>)}
                  </select>
                </label>
              )}
              <label>{t('activity.actualMinutes')}
                <input aria-label={t('activity.actualMinutes')} type="number" min="0" step="0.5" value={minutes} placeholder={t('activity.minutesPlaceholder')} onChange={(event) => setMinutes(event.target.value)} />
              </label>
              <label>{t('activity.workDate')}
                <input type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} />
              </label>
              <label>{t('activity.startOptional')}
                <input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              </label>
              <label>{t('activity.billability')}
                <select value={billability} onChange={(event) => setBillability(event.target.value as Billability)}>
                  {BILLABILITY.map((value) => <option key={value} value={value}>{t(`billability.${value}` as 'billability.UNDECIDED')}</option>)}
                </select>
              </label>
            </div>
            <button type="submit" className="secondary-button" disabled={localBusy || busy}>{t('activity.confirmActualTime')}</button>
          </form>
        </details>
      </div>

      <div className="card-actions activity-actions">
        <button type="button" className="text-button" onClick={() => setEditing((value) => !value)} aria-expanded={editing}>
          {editing ? t('activity.closeEditor') : t('activity.editDetails')}
        </button>
        {(evidenceParts.length > 1 || singleThread) && <span className="hint">{t('activity.splitHint')}</span>}
      </div>

      {editing && (
        <form className="edit-form" onSubmit={(event) => { event.preventDefault(); void saveEdits(); }}>
          <label className="span-2">{t('activity.title')}
            <input required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <label>{t('activity.outcomeStatus')}
            <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as ActivityStatus })}>
              {STATUSES.map((status) => <option key={status} value={status}>{t(`status.${status}` as 'status.drafted')}</option>)}
            </select>
          </label>
          <label>{t('activity.issue')}
            <input value={draft.issue} placeholder={t('activity.issuePlaceholder')} onChange={(event) => setDraft({ ...draft, issue: event.target.value })} />
          </label>
          <ActivityContextFields clients={clients} projects={projects}
            value={{ client: draft.client, project: draft.project, clientId: draft.clientId, projectId: draft.projectId, role: draft.role }}
            onChange={(context) => setDraft({ ...draft, ...context })} />
          <label className="span-2">{t('activity.contextField')}
            <textarea rows={2} value={draft.context} onChange={(event) => setDraft({ ...draft, context: event.target.value })} />
          </label>
          <label className="span-2">{t('activity.blockerField')}
            <textarea rows={2} value={draft.blocker} onChange={(event) => setDraft({ ...draft, blocker: event.target.value })} />
          </label>
          <label className="inline-check"><input type="checkbox" checked={draft.private} onChange={(event) => setDraft({ ...draft, private: event.target.checked })} /> {t('activity.markPrivate')}</label>
          <label className="inline-check"><input type="checkbox" checked={draft.excluded} onChange={(event) => setDraft({ ...draft, excluded: event.target.checked })} /> {t('activity.exclude')}</label>
          <div className="form-actions span-2">
            <button type="submit" className="primary-button" disabled={localBusy || busy}>{t('activity.saveChanges')}</button>
            <span className="micro-copy">{t('activity.originalStored')}</span>
          </div>
        </form>
      )}

      {(evidenceParts.length > 1 || singleThread) && (
        <details className="split-merge">
          <summary>{t('activity.splitMerge')}</summary>
          <div className="split-grid">
            <fieldset>
              <legend>{singleThread ? t('activity.moveExcerpts') : t('activity.moveEvidence')}</legend>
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
              <input aria-label={t('activity.newTitlePlaceholder')} placeholder={t('activity.newTitlePlaceholder')} value={splitTitle} onChange={(event) => setSplitTitle(event.target.value)} />
              <button type="button" className="secondary-button" disabled={!splitValid || localBusy} onClick={() => { void split(); }}>
                {singleThread ? t('activity.splitExcerpts') : t('activity.splitEvidence')}
              </button>
            </fieldset>
            <fieldset>
              <legend>{t('activity.mergeInto')}</legend>
              <select aria-label={t('activity.mergeTarget')} value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}>
                <option value="">{t('activity.chooseTarget')}</option>
                {activity.mergeOptions?.filter((option) => option.id !== activity.id).map((option) => <option key={option.id} value={option.id}>{t('activity.mergeOption', { title: option.title, issue: option.issue ?? t('activity.noTicketShort') })}</option>)}
              </select>
              <button type="button" className="secondary-button" disabled={!mergeTarget || localBusy} onClick={() => { void merge(); }}>{t('activity.mergeButton')}</button>
              <p className="micro-copy">{t('activity.mergeNote')}</p>
            </fieldset>
          </div>
        </details>
      )}
    </article>
  );
}

function ManualAdd({ profileId, date, clients, projects, defaultClientId, defaultProjectId, onChanged, onError, onToast }: {
  profileId: string; date: string; clients: Client[]; projects: Project[];
  defaultClientId: string | null; defaultProjectId: string | null;
  onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const initialContext = (): { client: string; project: string; clientId: string | null; projectId: string | null; role: string | null } => {
    const client = clients.find((item) => item.id === defaultClientId) ?? null;
    const project = projects.find((item) => item.id === defaultProjectId) ?? null;
    return { client: client?.name ?? '', project: project?.name ?? '', clientId: client?.id ?? null, projectId: project?.id ?? null, role: null };
  };
  const [form, setForm] = useState({ title: '', issue: '', status: 'discussed' as ActivityStatus, minutes: '', workDate: date, ...initialContext() });
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm((current) => ({ ...current, workDate: date })); }, [date]);
  const submit = async (): Promise<void> => {
    setBusy(true);
    try {
      const numeric = form.minutes === '' ? null : Number(form.minutes);
      if (numeric !== null && (!Number.isFinite(numeric) || numeric < 0)) throw new Error(t('activity.manualMinutesError'));
      const created = await api<Activity>('/api/activity', {
        method: 'POST', body: {
          profileId, title: form.title, project: form.project || null, client: form.client || null,
          clientId: form.clientId || null, projectId: form.projectId || null, role: form.role || null,
          issue: form.issue || null, status: form.status, workDate: form.workDate,
          confirmedSeconds: numeric === null ? null : Math.round(numeric * 60),
        },
      });
      setForm({ title: '', issue: '', status: 'discussed', minutes: '', workDate: form.workDate, ...initialContext() });
      setOpen(false);
      await onChanged(created.evidence.map((evidence) => evidence.id));
      onToast(t('activity.manualToast'));
    } catch (error) { onError(error instanceof Error ? error.message : t('activity.manualAddError')); }
    finally { setBusy(false); }
  };
  return (
    <div className="manual-add">
      <button type="button" className="secondary-button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? t('activity.closeManual') : t('activity.addManual')}
      </button>
      {open && (
        <form className="manual-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label className="span-2">{t('activity.manualTitle')}
            <input required placeholder={t('activity.manualPlaceholder')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          </label>
          <label>{t('activity.outcome')}
            <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as ActivityStatus })}>
              {STATUSES.map((status) => <option key={status} value={status}>{t(`status.${status}` as 'status.drafted')}</option>)}
            </select>
          </label>
          <label>{t('activity.minutesOptional')}
            <input type="number" min="0" step="0.5" value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })} />
          </label>
          <label>{t('activity.workDate')}
            <input type="date" value={form.workDate} onChange={(event) => setForm({ ...form, workDate: event.target.value })} />
          </label>
          <label>{t('activity.issueOptional')}
            <input value={form.issue} onChange={(event) => setForm({ ...form, issue: event.target.value })} />
          </label>
          <ActivityContextFields clients={clients} projects={projects}
            value={{ client: form.client, project: form.project, clientId: form.clientId, projectId: form.projectId, role: form.role }}
            onChange={(context) => setForm({ ...form, ...context })} />
          <div className="form-actions span-2"><button className="primary-button" type="submit" disabled={busy}>{t('activity.addActivity')}</button></div>
        </form>
      )}
    </div>
  );
}

export function ActivityPanel({ state, selectedIds, date, busy, onChanged, onError, onToast }: PanelProps) {
  const { t, locale } = useI18n();
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const included = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selected.has(evidence.id)));
  const excluded = state.activities.filter((activity) => activity.excluded || activity.private);
  const mergeOptions = included.map((activity) => ({ id: activity.id, title: activity.title, issue: activity.issue }));
  const summary = state.summary;
  return (
    <section className="panel activities-panel" aria-labelledby="activities-heading">
      <div className="panel-heading">
        <div>
          <p className="step-label">{t('activity.step')}</p>
          <h2 id="activities-heading">{t('activity.heading')}</h2>
        </div>
        <span className="count-chip">{t('activity.included', { count: included.length })}</span>
      </div>
      <DayTape state={state} selectedIds={selectedIds} />
      <dl className="summary-strip summary-strip-flat">
        <div className="summary-metric"><dt>{t('activity.selectedItems')}</dt><dd>{summary.selectedThreads}</dd></div>
        <div className="summary-metric"><dt>{t('activity.confirmedTime')}</dt><dd>{formatDuration(summary.confirmedSeconds, locale)}</dd></div>
        <div className={`summary-metric${summary.unresolvedOverlapSeconds > 0 ? ' has-warning' : ''}`}><dt>{t('activity.overlaps')}</dt><dd>{formatDuration(summary.unresolvedOverlapSeconds, locale)}</dd></div>
        <div className={`summary-metric${summary.unmatchedIssues > 0 ? ' has-warning' : ''}`}><dt>{t('activity.unmatched')}</dt><dd>{summary.unmatchedIssues}</dd></div>
        <div className="summary-metric"><dt>{t('activity.missingEvidence')}</dt><dd>{summary.missingEvidence}</dd></div>
      </dl>
      {state.warnings.length > 0 && (
        <div className="warning-stack" role="status">
          {state.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      )}
      {state.missedItems.length > 0 && (
        <div className="missed-queue">
          <strong>{t('activity.missedTitle', { count: state.missedItems.length })}</strong>
          <p>{t('activity.missedBody')}</p>
          <ul>{state.missedItems.map((item) => <li key={item.id}>{item.title} · {formatLocal(item.timestamp, state.profile.timezone, locale)}</li>)}</ul>
        </div>
      )}
      <div className="activity-list">
        {included.length === 0 && (
          <div className="empty-state">
            <strong>{t('activity.emptyTitle')}</strong>
            <p>{t('activity.emptyBody')}</p>
          </div>
        )}
        {included.map((activity) => (
          <ActivityCard key={activity.id} activity={{ ...activity, mergeOptions }} profile={state.profile}
            clients={state.clients} projects={state.projects} date={date} busy={busy}
            onChanged={onChanged} onError={onError} onToast={onToast} />
        ))}
      </div>
      {excluded.length > 0 && (
        <div className="excluded-block">
          <h3>{t('activity.excludedPrivate')}</h3>
          {excluded.map((activity) => (
            <div key={activity.id} className="excluded-row">
              <div><strong>{activity.title}</strong><span>{activity.issue ? `${activity.issue} · ` : ''}{activity.confidenceReason}</span></div>
              {activity.private && activity.excluded
                ? <span className="pinned-label">{t('activity.pinnedExclusion')}</span>
                : <button type="button" className="text-button" disabled={busy} onClick={async () => {
                  try { await api(`/api/activity/${activity.id}`, { method: 'PATCH', body: { profileId: state.profile.id, changes: { excluded: false, private: false } } }); await onChanged(); }
                  catch (error) { onError(error instanceof Error ? error.message : t('activity.restoreError')); }
                }}>{t('activity.restore')}</button>}
            </div>
          ))}
        </div>
      )}
      <ManualAdd profileId={state.profile.id} date={date} clients={state.clients} projects={state.projects}
        defaultClientId={state.filters.clientId} defaultProjectId={state.filters.projectId}
        onChanged={onChanged} onError={onError} onToast={onToast} />
    </section>
  );
}
