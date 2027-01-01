import { Clock, Info, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Activity, ActivityStatus, Billability, Client, Profile, Project, ReviewState, TimeEntry } from '../contracts.js';
import { api } from './api.js';
import { Badge } from './components/ui/badge.js';
import { Button } from './components/ui/button.js';
import { Card } from './components/ui/card.js';
import { Checkbox } from './components/ui/checkbox.js';
import { DatePicker } from './components/ui/date-picker.js';
import { Disclosure } from './components/ui/disclosure.js';
import { Input, Textarea } from './components/ui/input.js';
import { Label } from './components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { cn } from './components/ui/utils.js';
import { useI18n } from './i18n.js';
import { formatDuration, formatLocal, formatLocalTime, zonedTimeToIso } from './time.js';
import { ActivityContextFields } from './work/ActivityContextFields.js';

const STATUSES: ActivityStatus[] = ['discussed', 'investigated', 'drafted', 'implemented', 'verified', 'delivered', 'blocked', 'unknown'];
const BILLABILITY: Billability[] = ['UNDECIDED', 'BILLABLE', 'NONBILLABLE'];

const STATUS_DOT: Record<ActivityStatus, string> = {
  discussed: 'bg-muted-foreground',
  investigated: 'bg-brand',
  drafted: 'bg-warning',
  implemented: 'bg-brand',
  verified: 'bg-success',
  delivered: 'bg-success',
  blocked: 'bg-destructive',
  unknown: 'bg-muted-foreground',
};

const STATUS_BADGE: Record<ActivityStatus, 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  discussed: 'neutral',
  investigated: 'brand',
  drafted: 'brand',
  implemented: 'brand',
  verified: 'success',
  delivered: 'success',
  blocked: 'danger',
  unknown: 'neutral',
};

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
    <div className="day-tape-wrap rounded-xl border border-border bg-muted/30 p-4">
      <div className="tape-heading mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
        <span className="font-medium text-foreground">{t('activity.tapeHeading', { duration: formatDuration(total, locale) })}</span>
        <span className="tape-observed text-muted-foreground">{t('activity.tapeObserved', { duration: formatDuration(state.summary.observedSeconds, locale) })}</span>
      </div>
      <div className="day-tape" role="img" aria-label={t('activity.tapeAria', { duration: formatDuration(total, locale), count: included.length })}>
        {total === 0 && <span className="tape-empty flex flex-1 items-center justify-center px-3 text-[12px] text-muted-foreground">{t('activity.tapeEmpty')}</span>}
        {entries.map((item, index) => (
          <span
            key={item.entry.id}
            className="tape-segment"
            title={t('activity.tapeLabel', { title: item.activity.title, duration: formatDuration(item.entry.confirmedSeconds, locale) })}
            style={{ width: `${((item.entry.confirmedSeconds ?? 0) / total) * 100}%`, background: palette[index % palette.length] }}
          />
        ))}
      </div>
      {entries.length > 0 && (
        <div className="tape-legend mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
          {entries.map((item, index) => (
            <span key={item.entry.id} className="inline-flex items-center gap-1.5">
              <i className="size-2 rounded-full" style={{ background: palette[index % palette.length] }} />
              {item.activity.issue ?? item.activity.project ?? t('activity.unmatched')} · {formatDuration(item.entry.confirmedSeconds, locale)}
            </span>
          ))}
        </div>
      )}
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
  const [timeOpen, setTimeOpen] = useState(false);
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

  const fieldId = (name: string): string => `${name}-${activity.id}`;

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
    setTimeOpen(false);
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
  const canSplitMerge = evidenceParts.length > 1 || singleThread;
  const clientEntity = clients.find((client) => client.id === activity.clientId)
    ?? clients.find((client) => client.name.toLowerCase() === activity.client?.toLowerCase());
  const roleLabel = activity.role
    ? (() => { const key = `work.role.${activity.role}` as 'work.role.other'; const translated = t(key); return translated === key ? activity.role : translated; })()
    : null;

  return (
    <article className="activity-card rounded-xl border border-border bg-card" data-activity-id={activity.id}>
      <div className="p-5 sm:p-6">
        <header className="activity-head">
          <div className="activity-title-row flex items-start gap-3">
            <span className={cn('status-dot mt-2 size-2.5 shrink-0 rounded-full', STATUS_DOT[activity.status])} aria-hidden="true" />
            <h3 className="text-[17px] font-semibold leading-snug tracking-tight">{activity.title}</h3>
          </div>
          <div className="activity-meta mt-2.5 flex flex-wrap items-center gap-1.5 pl-[22px]">
            <div className="activity-badges flex flex-wrap items-center gap-1.5">
              <Badge variant={STATUS_BADGE[activity.status]} className={`status-badge status-${activity.status}`}>{t(`status.${activity.status}` as 'status.drafted')}</Badge>
              {activity.issue ? <Badge variant="brand" className="issue-chip font-mono text-[12px]">{activity.issue}</Badge> : <Badge variant="warning" className="unmatched-chip">{t('activity.noTicket')}</Badge>}
              {activity.client && (
                <Badge variant="neutral" className="client-chip gap-1.5" data-client-id={clientEntity?.id ?? ''}>
                  <i className="size-1.5 rounded-full" style={{ background: clientEntity?.color ?? 'var(--muted-foreground)' }} aria-hidden="true" />
                  {activity.client}
                </Badge>
              )}
              {activity.project && <Badge variant="outline" className="project-chip">{activity.project}</Badge>}
              {roleLabel && <Badge variant="outline" className="role-chip">{roleLabel}</Badge>}
              {activity.private && <Badge variant="neutral" className="pinned-label">{t('activity.private')}</Badge>}
            </div>
          </div>
        </header>

        <p className="confidence-line mt-4 flex items-start gap-2 text-[13.5px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span><strong className="font-medium text-secondary-foreground">{t('activity.whyGrouped')}</strong> {activity.confidenceReason}</span>
        </p>

        {(activity.context || activity.blocker) && (
          <div className="activity-notes mt-4 grid gap-2.5">
            {activity.context && (
              <p className="context-line rounded-lg border-l-2 border-brand-border bg-brand-soft/50 px-3.5 py-2.5 text-[14px] leading-relaxed text-secondary-foreground">
                <strong className="font-semibold text-foreground">{t('activity.context')}</strong> {activity.context}
              </p>
            )}
            {activity.blocker && (
              <p className="blocker-line rounded-lg border-l-2 border-warning/60 bg-warning/10 px-3.5 py-2.5 text-[14px] leading-relaxed text-secondary-foreground">
                <strong className="font-semibold text-foreground">{t('activity.blocker')}</strong> {activity.blocker}
              </p>
            )}
          </div>
        )}

        <div className="activity-section evidence-section mt-4">
          <div className="evidence-chips flex flex-wrap gap-2">
            {evidenceParts.length === 0 && <span className="text-[13px] text-muted-foreground">{t('activity.noEvidence')}</span>}
            {evidenceParts.map((evidence) => (
              <details key={evidence.id} className="evidence-chip group w-full rounded-lg border border-border bg-background/50 px-3.5 py-2.5 sm:w-auto sm:max-w-full">
                <summary className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-medium text-secondary-foreground">
                  <span className="min-w-0">{evidence.title}</span>
                  <span className="text-[12.5px] font-normal text-muted-foreground">{evidence.issue ?? t('activity.noIssue')}</span>
                </summary>
                <div className="mt-2 max-w-xl border-t border-border/70 pt-2">
                  <p className="text-[13.5px] leading-relaxed text-muted-foreground">{evidence.excerpt}</p>
                  <div className="mt-2 border-t border-border/60 pt-2">
                    <span className="block text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">{t('activity.technical')}</span>
                    <code className="mt-1 block break-all font-mono text-[12px] text-muted-foreground">{evidence.id} · {evidence.locator}</code>
                  </div>
                </div>
              </details>
            ))}
          </div>
        </div>

        <div className="activity-section time-block mt-5 rounded-xl border border-border bg-muted/30 p-4">
          <div className="time-totals flex flex-wrap gap-x-8 gap-y-3">
            <div>
              <span className="label block text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{t('activity.confirmed')}</span>
              <strong className="mt-0.5 block text-[19px] font-semibold tabular-nums text-foreground">{formatDuration(confirmedTotal, locale)}</strong>
            </div>
            <div>
              <span className="label block text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{t('activity.proposedOnly')}</span>
              <strong className="mt-0.5 block text-[19px] font-semibold tabular-nums text-secondary-foreground">{proposedTotal > 0 ? formatDuration(proposedTotal, locale) : t('common.none')}</strong>
            </div>
            {entries.some((entry) => entry.overlapState !== 'NONE') && (
              <div>
                <span className="label block text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{t('activity.overlapCheck')}</span>
                <strong className="mt-0.5 block text-[19px] font-semibold text-warning">{entries.some((entry) => entry.overlapState === 'UNRESOLVED') ? t('activity.needsAssignment') : t('activity.durationOnly')}</strong>
              </div>
            )}
          </div>

          {timeOpen && (
            <form className="time-form mt-4 border-t border-border pt-4" onSubmit={(event) => { event.preventDefault(); void confirmTime(); }}>
              <div className="field-row grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {entries.length > 1 && (
                  <div className="grid gap-2">
                    <Label htmlFor={fieldId('entry')}>{t('activity.timeEntry')}</Label>
                    <Select value={entryId} onValueChange={setEntryId}>
                      <SelectTrigger id={fieldId('entry')} aria-label={t('activity.timeEntry')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {entries.map((entry, index) => (
                          <SelectItem key={entry.id} value={entry.id}>{t('activity.entryOption', { index: index + 1, date: entry.workDate, origin: entry.origin })}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="grid gap-2">
                  <Label htmlFor={fieldId('minutes')}>{t('activity.actualMinutes')}</Label>
                  <Input id={fieldId('minutes')} aria-label={t('activity.actualMinutes')} type="number" min="0" step="0.5" value={minutes} placeholder={t('activity.minutesPlaceholder')} onChange={(event) => setMinutes(event.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={fieldId('workdate')}>{t('activity.workDate')}</Label>
                  <DatePicker
                    id={fieldId('workdate')}
                    ariaLabel={t('activity.workDate')}
                    value={workDate}
                    onChange={setWorkDate}
                    timezone={profile.timezone}
                    locale={locale}
                    clearable={false}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={fieldId('start')}>{t('activity.startOptional')}</Label>
                  <Input id={fieldId('start')} type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={fieldId('billability')}>{t('activity.billability')}</Label>
                  <Select value={billability} onValueChange={(value) => setBillability(value as Billability)}>
                    <SelectTrigger id={fieldId('billability')} aria-label={t('activity.billability')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BILLABILITY.map((value) => <SelectItem key={value} value={value}>{t(`billability.${value}` as 'billability.UNDECIDED')}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="form-actions mt-4 flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" disabled={localBusy || busy}>{t('activity.confirmActualTime')}</Button>
                <Button variant="ghost" onClick={() => setTimeOpen(false)}>{t('common.cancel')}</Button>
              </div>
            </form>
          )}
        </div>

        <div className="card-actions activity-actions mt-4 flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setTimeOpen((value) => !value)} aria-expanded={timeOpen}>
            <Clock />
            {timeOpen ? t('activity.closeEditor') : t('activity.confirmTime')}
          </Button>
          <Button variant="ghost" onClick={() => setEditing((value) => !value)} aria-expanded={editing}>
            <Pencil />
            {editing ? t('activity.closeEditor') : t('activity.editDetails')}
          </Button>
        </div>
      </div>

      {editing && (
        <form className="edit-form border-t border-border px-5 py-5 sm:px-6" onSubmit={(event) => { event.preventDefault(); void saveEdits(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor={fieldId('title')}>{t('activity.title')}</Label>
              <Input id={fieldId('title')} required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId('status')}>{t('activity.outcomeStatus')}</Label>
              <Select value={draft.status} onValueChange={(value) => setDraft({ ...draft, status: value as ActivityStatus })}>
                <SelectTrigger id={fieldId('status')} aria-label={t('activity.outcomeStatus')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((status) => <SelectItem key={status} value={status}>{t(`status.${status}` as 'status.drafted')}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId('issue')}>{t('activity.issue')}</Label>
              <Input id={fieldId('issue')} value={draft.issue} placeholder={t('activity.issuePlaceholder')} onChange={(event) => setDraft({ ...draft, issue: event.target.value })} />
            </div>
            <ActivityContextFields
              clients={clients}
              projects={projects}
              idPrefix={fieldId('ctx')}
              value={{ client: draft.client, project: draft.project, clientId: draft.clientId, projectId: draft.projectId, role: draft.role }}
              onChange={(context) => setDraft({ ...draft, ...context })}
            />
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor={fieldId('context')}>{t('activity.contextField')}</Label>
              <Textarea id={fieldId('context')} rows={2} value={draft.context} onChange={(event) => setDraft({ ...draft, context: event.target.value })} />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor={fieldId('blocker')}>{t('activity.blockerField')}</Label>
              <Textarea id={fieldId('blocker')} rows={2} value={draft.blocker} onChange={(event) => setDraft({ ...draft, blocker: event.target.value })} />
            </div>
            <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
              <div className="inline-check flex items-center gap-2.5">
                <Checkbox id={fieldId('private')} aria-label={t('activity.markPrivate')} checked={draft.private} onCheckedChange={(value) => setDraft({ ...draft, private: value === true })} />
                <Label htmlFor={fieldId('private')} className="cursor-pointer text-[14px] font-normal text-secondary-foreground">{t('activity.markPrivate')}</Label>
              </div>
              <div className="inline-check flex items-center gap-2.5">
                <Checkbox id={fieldId('excluded')} aria-label={t('activity.exclude')} checked={draft.excluded} onCheckedChange={(value) => setDraft({ ...draft, excluded: value === true })} />
                <Label htmlFor={fieldId('excluded')} className="cursor-pointer text-[14px] font-normal text-secondary-foreground">{t('activity.exclude')}</Label>
              </div>
            </div>
            <div className="form-actions flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button type="submit" variant="primary" disabled={localBusy || busy}>{t('activity.saveChanges')}</Button>
              <span className="text-[13px] text-muted-foreground">{t('activity.originalStored')}</span>
            </div>
          </div>
        </form>
      )}

      <div className="border-t border-border px-5 py-3.5 sm:px-6">
        <Disclosure
          title={t('activity.advanced')}
          className="border-transparent bg-transparent"
          summaryClassName="px-0 py-1.5 text-[13.5px]"
          contentClassName="px-0 pb-2 pt-2"
        >
          <div className="space-y-4">
            {entries.length > 0 && (
              <div className="time-entries">
                <h4 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{t('activity.timeEntriesSummary', { count: entries.length })}</h4>
                <ul className="time-entry-list mt-2 space-y-1.5 text-[13.5px] text-muted-foreground">
                  {entries.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/40 px-3 py-2">
                      <span className="font-medium text-secondary-foreground">{entry.workDate} · {entry.origin}</span>
                      <span>{t('activity.proposedConfirmed', { proposed: formatDuration(entry.proposedSeconds, locale), confirmed: entry.confirmedSeconds === null ? t('activity.notConfirmed') : formatDuration(entry.confirmedSeconds, locale) })}</span>
                      <span className={`bill-${entry.billability.toLowerCase()}`}>{t(`billability.${entry.billability}` as 'billability.UNDECIDED')}</span>
                      {entry.startAt && <span>{formatLocal(entry.startAt, profile.timezone, locale)}</span>}
                      {entry.overlapState !== 'NONE' && <span className="warn-text text-warning">{entry.overlapState === 'UNRESOLVED' ? t('activity.overlapUnresolved') : t('activity.overlapUnknown')}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canSplitMerge && (
              <div className="split-merge">
                <p className="mb-3 text-[13.5px] text-muted-foreground">{t('activity.splitHint')}</p>
                <div className="split-grid grid gap-4 md:grid-cols-2">
                  <fieldset className="rounded-lg border border-border p-4">
                    <legend className="px-1 text-[13px] font-medium text-muted-foreground">{singleThread ? t('activity.moveExcerpts') : t('activity.moveEvidence')}</legend>
                    <div className="space-y-2.5">
                      {singleThread && splitPartOptions.map((part) => (
                        <div key={part.id} className="inline-check flex items-start gap-2.5">
                          <Checkbox
                            aria-label={`${part.actor} · ${part.text.slice(0, 60)}`}
                            checked={splitIds.has(part.id)}
                            onCheckedChange={(value) => {
                              setSplitIds((current) => {
                                const next = new Set(current);
                                if (value === true) next.add(part.id); else next.delete(part.id);
                                return next;
                              });
                            }}
                            className="mt-0.5"
                          />
                          <span className="text-[13.5px] leading-relaxed text-secondary-foreground"><strong>{part.actor}</strong> · {part.text.slice(0, 90)}{part.text.length > 90 ? '…' : ''}</span>
                        </div>
                      ))}
                      {!singleThread && evidenceParts.map((evidence) => (
                        <div key={evidence.id} className="inline-check flex items-start gap-2.5">
                          <Checkbox
                            aria-label={evidence.title}
                            checked={splitIds.has(evidence.id)}
                            onCheckedChange={(value) => {
                              setSplitIds((current) => {
                                const next = new Set(current);
                                if (value === true) next.add(evidence.id); else next.delete(evidence.id);
                                return next;
                              });
                            }}
                            className="mt-0.5"
                          />
                          <span className="text-[13.5px] leading-relaxed text-secondary-foreground">{evidence.title}</span>
                        </div>
                      ))}
                      <Input aria-label={t('activity.newTitlePlaceholder')} placeholder={t('activity.newTitlePlaceholder')} value={splitTitle} onChange={(event) => setSplitTitle(event.target.value)} />
                      <Button variant="secondary" disabled={!splitValid || localBusy} onClick={() => { void split(); }}>
                        {singleThread ? t('activity.splitExcerpts') : t('activity.splitEvidence')}
                      </Button>
                    </div>
                  </fieldset>
                  <fieldset className="rounded-lg border border-border p-4">
                    <legend className="px-1 text-[13px] font-medium text-muted-foreground">{t('activity.mergeInto')}</legend>
                    <div className="space-y-2.5">
                      <Select value={mergeTarget || undefined} onValueChange={setMergeTarget}>
                        <SelectTrigger aria-label={t('activity.mergeTarget')}>
                          <SelectValue placeholder={t('activity.chooseTarget')} />
                        </SelectTrigger>
                        <SelectContent>
                          {activity.mergeOptions?.filter((option) => option.id !== activity.id).map((option) => (
                            <SelectItem key={option.id} value={option.id}>{t('activity.mergeOption', { title: option.title, issue: option.issue ?? t('activity.noTicketShort') })}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button variant="secondary" disabled={!mergeTarget || localBusy} onClick={() => { void merge(); }}>{t('activity.mergeButton')}</Button>
                      <p className="text-[13px] leading-relaxed text-muted-foreground">{t('activity.mergeNote')}</p>
                    </div>
                  </fieldset>
                </div>
              </div>
            )}

            <p className="revision text-[12.5px] text-muted-foreground">{t('activity.revision', { revision: activity.revision })}</p>
          </div>
        </Disclosure>
      </div>
    </article>
  );
}

function ManualAdd({ profileId, timezone, date, clients, projects, defaultClientId, defaultProjectId, onChanged, onError, onToast }: {
  profileId: string; timezone: string; date: string; clients: Client[]; projects: Project[];
  defaultClientId: string | null; defaultProjectId: string | null;
  onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const { t, locale } = useI18n();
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
      <Button variant="secondary" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? <X /> : <Plus />}
        {open ? t('activity.closeManual') : t('activity.addManual')}
      </Button>
      {open && (
        <form className="manual-form mt-4 grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="manual-title">{t('activity.manualTitle')}</Label>
            <Input id="manual-title" required placeholder={t('activity.manualPlaceholder')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="manual-status">{t('activity.outcome')}</Label>
            <Select value={form.status} onValueChange={(value) => setForm({ ...form, status: value as ActivityStatus })}>
              <SelectTrigger id="manual-status" aria-label={t('activity.outcome')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.map((status) => <SelectItem key={status} value={status}>{t(`status.${status}` as 'status.drafted')}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="manual-minutes">{t('activity.minutesOptional')}</Label>
            <Input id="manual-minutes" type="number" min="0" step="0.5" value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="manual-date">{t('activity.workDate')}</Label>
            <DatePicker id="manual-date" ariaLabel={t('activity.workDate')} value={form.workDate} onChange={(value) => setForm({ ...form, workDate: value })} timezone={timezone} locale={locale} clearable={false} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="manual-issue">{t('activity.issueOptional')}</Label>
            <Input id="manual-issue" value={form.issue} onChange={(event) => setForm({ ...form, issue: event.target.value })} />
          </div>
          <ActivityContextFields
            clients={clients}
            projects={projects}
            idPrefix="manual-ctx"
            value={{ client: form.client, project: form.project, clientId: form.clientId, projectId: form.projectId, role: form.role }}
            onChange={(context) => setForm({ ...form, ...context })}
          />
          <div className="form-actions flex items-end gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy}>{t('activity.addActivity')}</Button>
          </div>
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
    <section className="activities-panel scroll-mt-24" id="step-review" aria-labelledby="activities-heading">
      <div className="panel-heading mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-4">
          <span className="mt-0.5 hidden size-9 shrink-0 items-center justify-center rounded-full border border-brand-border bg-brand-soft text-[14px] font-semibold text-brand sm:flex" aria-hidden="true">3</span>
          <div className="min-w-0">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-brand">{t('activity.step')}</p>
            <h2 id="activities-heading" className="text-xl font-semibold tracking-tight sm:text-[22px]">{t('activity.heading')}</h2>
            <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-muted-foreground">{t('activity.subtitle')}</p>
          </div>
        </div>
        <Badge variant="neutral" className="count-chip px-3 py-1 text-[13px]">{t('activity.included', { count: included.length })}</Badge>
      </div>

      <div className="space-y-4">
        <DayTape state={state} selectedIds={selectedIds} />

        <dl className="summary-strip summary-strip-flat grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
          <div className="summary-metric bg-card px-4 py-3.5"><dt className="text-[12.5px] font-medium text-muted-foreground">{t('activity.selectedItems')}</dt><dd className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight text-foreground">{summary.selectedThreads}</dd></div>
          <div className="summary-metric bg-card px-4 py-3.5"><dt className="text-[12.5px] font-medium text-muted-foreground">{t('activity.confirmedTime')}</dt><dd className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight text-foreground">{formatDuration(summary.confirmedSeconds, locale)}</dd></div>
          <div className={`summary-metric bg-card px-4 py-3.5${summary.unresolvedOverlapSeconds > 0 ? ' has-warning' : ''}`}><dt className="text-[12.5px] font-medium text-muted-foreground">{t('activity.overlaps')}</dt><dd className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight text-foreground">{formatDuration(summary.unresolvedOverlapSeconds, locale)}</dd></div>
          <div className={`summary-metric bg-card px-4 py-3.5${summary.unmatchedIssues > 0 ? ' has-warning' : ''}`}><dt className="text-[12.5px] font-medium text-muted-foreground">{t('activity.unmatched')}</dt><dd className={`mt-1 text-[20px] font-semibold tabular-nums tracking-tight ${summary.unmatchedIssues > 0 ? 'text-warning' : 'text-foreground'}`}>{summary.unmatchedIssues}</dd></div>
          <div className="summary-metric bg-card px-4 py-3.5"><dt className="text-[12.5px] font-medium text-muted-foreground">{t('activity.missingEvidence')}</dt><dd className="mt-1 text-[20px] font-semibold tabular-nums tracking-tight text-foreground">{summary.missingEvidence}</dd></div>
        </dl>

        {state.warnings.length > 0 && (
          <div className="warning-stack space-y-1 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-[13.5px] leading-relaxed text-warning" role="status">
            {state.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}

        {state.missedItems.length > 0 && (
          <div className="missed-queue rounded-xl border border-border bg-muted/30 p-4">
            <strong className="text-[14px] font-semibold">{t('activity.missedTitle', { count: state.missedItems.length })}</strong>
            <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('activity.missedBody')}</p>
            <ul className="mt-2 space-y-1 text-[13.5px] text-secondary-foreground">
              {state.missedItems.map((item) => <li key={item.id}>{item.title} · {formatLocal(item.timestamp, state.profile.timezone, locale)}</li>)}
            </ul>
          </div>
        )}

        <div className="activity-list space-y-4">
          {included.length === 0 && (
            <div className="empty-state rounded-xl border border-dashed border-input bg-muted/30 px-5 py-10 text-center">
              <strong className="block text-[15px] font-semibold text-foreground">{t('activity.emptyTitle')}</strong>
              <p className="mt-1 text-[14px] text-muted-foreground">{t('activity.emptyBody')}</p>
            </div>
          )}
          {included.map((activity) => (
            <ActivityCard key={activity.id} activity={{ ...activity, mergeOptions }} profile={state.profile}
              clients={state.clients} projects={state.projects} date={date} busy={busy}
              onChanged={onChanged} onError={onError} onToast={onToast} />
          ))}
        </div>

        {excluded.length > 0 && (
          <Card className="excluded-block p-5">
            <h3 className="text-[15px] font-semibold">{t('activity.excludedPrivate')}</h3>
            <div className="mt-3 space-y-2">
              {excluded.map((activity) => (
                <div key={activity.id} className="excluded-row flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/50 px-3.5 py-3">
                  <div className="min-w-0">
                    <strong className="block text-[14px] font-medium">{activity.title}</strong>
                    <span className="text-[13px] text-muted-foreground">{activity.issue ? `${activity.issue} · ` : ''}{activity.confidenceReason}</span>
                  </div>
                  {activity.private && activity.excluded
                    ? <Badge variant="neutral" className="pinned-label">{t('activity.pinnedExclusion')}</Badge>
                    : (
                      <Button variant="ghost" size="sm" disabled={busy} onClick={async () => {
                        try { await api(`/api/activity/${activity.id}`, { method: 'PATCH', body: { profileId: state.profile.id, changes: { excluded: false, private: false } } }); await onChanged(); }
                        catch (error) { onError(error instanceof Error ? error.message : t('activity.restoreError')); }
                      }}>
                        <RotateCcw />
                        {t('activity.restore')}
                      </Button>
                    )}
                </div>
              ))}
            </div>
          </Card>
        )}

        <ManualAdd profileId={state.profile.id} timezone={state.profile.timezone} date={date}
          clients={state.clients} projects={state.projects}
          defaultClientId={state.filters.clientId} defaultProjectId={state.filters.projectId}
          onChanged={onChanged} onError={onError} onToast={onToast} />
      </div>
    </section>
  );
}
