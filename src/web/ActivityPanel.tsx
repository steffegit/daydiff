import { AlertTriangle, CheckCircle2, ChevronRight, EyeOff, Link2, Lock, Minus, MoreHorizontal, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Activity, ActivityStatus, Billability, Client, Evidence, Profile, Project, ReviewState, Source, TimeEntry } from '../contracts.js';
import { api } from './api.js';
import { Button } from './components/ui/button.js';
import { Checkbox } from './components/ui/checkbox.js';
import { DatePicker } from './components/ui/date-picker.js';
import { Disclosure } from './components/ui/disclosure.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './components/ui/dropdown-menu.js';
import { Input, Textarea } from './components/ui/input.js';
import { Label } from './components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { cn } from './components/ui/utils.js';
import { useI18n } from './i18n.js';
import { UNASSIGNED_COLOR } from './shell/projectColors.js';
import { SourceIcon } from './shell/SourceIcon.js';
import { SnippetChatDialog, type InspectState } from './SnippetChatDialog.js';
import { formatCompactDuration, formatDuration, formatLocal, formatLocalTime, zonedTimeToIso } from './time.js';
import { ActivityContextFields } from './work/ActivityContextFields.js';
import { evidenceDuration, fileName, SectionHeading } from './work/evidence.js';

const STATUSES: ActivityStatus[] = ['discussed', 'investigated', 'drafted', 'implemented', 'verified', 'delivered', 'blocked', 'unknown'];
const BILLABILITY: Billability[] = ['UNDECIDED', 'BILLABLE', 'NONBILLABLE'];
const PRESETS = [15, 30, 45, 60, 90];

interface PanelProps {
  state: ReviewState;
  selectedIds: Set<string>;
  selectedParts: Record<string, string[]>;
  pinnedIds: Set<string>;
  date: string;
  busy: boolean;
  colors: Map<string, string>;
  /** The expanded task; owned by the day so "Needs you" can open one. */
  openId: string | null;
  onOpenIdChange: (id: string | null) => void;
  onSetEvidence: (evidenceIds: string[], included: boolean) => void;
  onTogglePart: (evidence: Evidence, partId: string, checked: boolean) => void;
  onDeleteEvidence: (evidenceId: string) => void;
  onChanged: (extraEvidenceIds?: string[]) => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

type ActivityWithMerge = Activity & { mergeOptions?: Array<{ id: string; title: string; issue: string | null }> };

function draftFrom(activity: Activity) {
  return {
    title: activity.title, status: activity.status, project: activity.project ?? '', client: activity.client ?? '',
    clientId: activity.clientId ?? null as string | null, projectId: activity.projectId ?? null as string | null,
    role: activity.role ?? null as string | null,
    issue: activity.issue ?? '', context: activity.context ?? '', blocker: activity.blocker ?? '',
    private: activity.private, excluded: activity.excluded,
  };
}

function minutesOf(entry: TimeEntry | undefined): string {
  if (!entry) return '';
  if (entry.confirmedSeconds !== null) return String(entry.confirmedSeconds / 60);
  if (entry.proposedSeconds !== null) return String(Math.round(entry.proposedSeconds / 60));
  return '';
}

interface SourceProps {
  sources: Map<string, Source>;
  selectedIds: Set<string>;
  pinnedIds: Set<string>;
  onToggleEvidence: (evidenceId: string, checked: boolean) => void;
  onOpenConversation: (evidenceId: string, trigger: HTMLElement | null) => void;
  onInspect: (evidenceId: string) => void;
  onDeleteEvidence: (evidenceId: string) => void;
}

/** One source of an activity, as a row inside the expanded task. */
function SourceRow({ evidence, timezone, busy, sources, selectedIds, pinnedIds, onToggleEvidence, onOpenConversation, onInspect, onDeleteEvidence }: SourceProps & {
  evidence: Evidence; timezone: string; busy: boolean;
}) {
  const { t, locale } = useI18n();
  const source = sources.get(evidence.sourceId);
  const pinned = pinnedIds.has(evidence.id);
  const checked = selectedIds.has(evidence.id) && !pinned;
  const parts = evidence.metadata.parts ?? [];
  const sourceLabel = source?.type ? t(`source.type.${source.type}` as 'source.type.text') : t('threads.sourceFallback');
  const via = source?.type === 'text' || source?.type === 'activity-csv' ? fileName(evidence.locator) : null;
  return (
    <li
      className={cn('source-row group flex h-8 min-w-0 items-center gap-2.5 rounded-md px-1.5 text-[12.5px] hover:bg-accent/60', !checked && 'text-faint', pinned && 'is-pinned')}
      data-evidence-id={evidence.id}
    >
      <Checkbox
        aria-label={t('work.sourceAria', { title: evidence.title })}
        checked={checked}
        disabled={pinned || busy}
        onCheckedChange={(value) => onToggleEvidence(evidence.id, value === true)}
      />
      <time className="w-[38px] shrink-0 text-muted-foreground tabular" dateTime={evidence.timestamp}>{formatLocalTime(evidence.timestamp, timezone, locale)}</time>
      <span className="flex w-4 shrink-0 justify-center" title={sourceLabel}>
        {pinned ? <EyeOff className="size-[15px] text-faint" aria-hidden="true" /> : <SourceIcon type={source?.type} />}
      </span>
      <span className="source-badge visually-hidden">{sourceLabel}</span>
      <button
        type="button"
        aria-haspopup="dialog"
        className={cn('source-title min-w-0 flex-1 truncate text-left', checked ? 'text-secondary-foreground hover:text-foreground' : 'text-faint')}
        onClick={(event) => onOpenConversation(evidence.id, event.currentTarget)}
      >
        {evidence.title}
        {via && <span className="ml-2 text-faint">{via}</span>}
      </button>
      {evidence.issue && <span className="shrink-0 font-mono text-[11.5px] text-faint">{evidence.issue}</span>}
      <span className="w-[44px] shrink-0 text-right text-faint tabular">{evidenceDuration(evidence) ?? ''}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={t('threads.moreActions')} className="-mr-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-faint opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100">
            <MoreHorizontal className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onOpenConversation(evidence.id, null)}>
            <ChevronRight />
            {t((parts.length || 1) === 1 ? 'threads.inspectOne' : 'threads.inspectMany', { count: parts.length || 1 })}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { onOpenConversation(evidence.id, null); onInspect(evidence.id); }}>
            <CheckCircle2 />
            {t('threads.checkSource')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive disabled={busy} onSelect={() => onDeleteEvidence(evidence.id)}>
            <Trash2 />
            {t('common.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function ActivityRow({ activity, profile, clients, projects, date, busy, color, open, included, dayEvidence, sourceProps, onSetIncluded, onOpenChange, onChanged, onError, onToast }: {
  activity: ActivityWithMerge; profile: Profile; clients: Client[]; projects: Project[]; date: string; busy: boolean; color: string;
  open: boolean; onOpenChange: (open: boolean) => void;
  /** Counts toward the day; left-out rows stay listed, quiet, with a way back in. */
  included: boolean;
  dayEvidence: Evidence[];
  sourceProps: SourceProps;
  onSetIncluded: (evidenceIds: string[], included: boolean) => void;
  onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState(() => draftFrom(activity));
  const [entryId, setEntryId] = useState(activity.timeEntries[0]?.id ?? '');
  const [minutes, setMinutes] = useState('');
  const [workDate, setWorkDate] = useState(date);
  const [startTime, setStartTime] = useState('');
  const [billability, setBillability] = useState<Billability>('UNDECIDED');
  const [splitIds, setSplitIds] = useState<Set<string>>(new Set());
  const [splitTitle, setSplitTitle] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const fieldId = (name: string): string => `${name}-${activity.id}`;
  const entries = activity.timeEntries;
  const selectedEntry = entries.find((entry) => entry.id === entryId) ?? entries[0];

  const resetTime = (): void => {
    const entry = activity.timeEntries.find((item) => item.id === entryId) ?? activity.timeEntries[0];
    setMinutes(minutesOf(entry));
    setWorkDate(entry?.workDate ?? date);
    setStartTime(entry?.startAt ? formatLocalTime(entry.startAt, profile.timezone) : '');
    setBillability(entry?.billability ?? 'UNDECIDED');
  };

  useEffect(() => {
    setDraft(draftFrom(activity));
    setSplitIds(new Set());
    setSplitTitle('');
    setEntryId((current) => activity.timeEntries.some((entry) => entry.id === current) ? current : activity.timeEntries[0]?.id ?? '');
  }, [activity.id, activity.revision]);

  useEffect(resetTime, [entryId, activity.revision, activity.timeEntries, date, profile.timezone]);

  const confirmedTotal = entries.reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  const proposedTotal = entries.reduce((sum, entry) => sum + (entry.proposedSeconds ?? 0), 0);
  const unconfirmed = confirmedTotal === 0 && proposedTotal > 0;

  const detailsChanged = JSON.stringify(draft) !== JSON.stringify(draftFrom(activity));
  const timeChanged = minutes !== minutesOf(selectedEntry)
    || (selectedEntry?.confirmedSeconds === null && minutes !== '')
    || workDate !== (selectedEntry?.workDate ?? date)
    || startTime !== (selectedEntry?.startAt ? formatLocalTime(selectedEntry.startAt, profile.timezone) : '')
    || billability !== (selectedEntry?.billability ?? 'UNDECIDED');

  const run = async (action: () => Promise<void>, success: string): Promise<void> => {
    setLocalBusy(true);
    try { await action(); onToast(success); }
    catch (error) { onError(error instanceof Error ? error.message : t('activity.actionFailed')); }
    finally { setLocalBusy(false); }
  };

  const save = (): Promise<void> => run(async () => {
    if (timeChanged) {
      const numeric = Number(minutes);
      if (minutes === '' || !Number.isFinite(numeric) || numeric < 0) throw new Error(t('activity.minutesError'));
    }
    if (detailsChanged) {
      await api(`/api/activity/${activity.id}`, {
        method: 'PATCH', body: {
          profileId: profile.id, changes: {
            ...draft, project: draft.project || null, client: draft.client || null,
            clientId: draft.clientId || null, projectId: draft.projectId || null, role: draft.role || null,
            issue: draft.issue || null, context: draft.context || null, blocker: draft.blocker || null,
          },
        },
      });
    }
    if (timeChanged) {
      const startAt = startTime ? zonedTimeToIso(workDate, startTime, profile.timezone) : null;
      await api(`/api/activity/${activity.id}/time`, {
        method: 'POST', body: {
          profileId: profile.id, entryId: entryId || undefined, workDate, confirmedSeconds: Math.round(Number(minutes) * 60), startAt, billability,
        },
      });
    }
    await onChanged();
    onOpenChange(false);
  }, detailsChanged ? t('activity.saveToast') : t('activity.timeToast'));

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
    await api('/api/activity/merge', { method: 'POST', body: { profileId: profile.id, targetId: mergeTarget, sourceId: activity.id } });
    await onChanged();
  }, t('activity.mergeToast'));

  const splitValid = splitIds.size > 0 && splitIds.size < (singleThread ? splitPartOptions.length : activity.evidence.length);
  const canSplitMerge = activity.evidence.length > 1 || singleThread;
  const clientEntity = clients.find((client) => client.id === activity.clientId)
    ?? clients.find((client) => client.name.toLowerCase() === activity.client?.toLowerCase());
  const overlap = entries.some((entry) => entry.overlapState === 'UNRESOLVED');
  const stepMinutes = (delta: number): void => {
    const current = Number(minutes) || 0;
    setMinutes(String(Math.max(0, Math.round((current + delta) / 5) * 5)));
  };

  // Quick ±15 min from the row itself; saved a moment after the last click.
  const [pendingSeconds, setPendingSeconds] = useState<number | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);
  useEffect(() => { setPendingSeconds(null); }, [activity.revision, confirmedTotal]);
  const shownSeconds = pendingSeconds ?? (confirmedTotal > 0 ? confirmedTotal : proposedTotal);
  const quickStep = (delta: number): void => {
    const base = pendingSeconds ?? (confirmedTotal > 0 ? confirmedTotal : proposedTotal);
    const next = Math.max(0, Math.round((base + delta) / 300) * 300);
    setPendingSeconds(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const entry = entries[0];
      const others = entries.slice(1).reduce((sum, item) => sum + (item.confirmedSeconds ?? item.proposedSeconds ?? 0), 0);
      void run(async () => {
        await api(`/api/activity/${activity.id}/time`, {
          method: 'POST', body: {
            profileId: profile.id, entryId: entry?.id, workDate: entry?.workDate ?? date,
            confirmedSeconds: Math.max(0, next - others), startAt: entry?.startAt ?? null, billability: entry?.billability ?? 'UNDECIDED',
          },
        });
        await onChanged();
      }, t('work.stepToast', { duration: formatCompactDuration(next) }));
    }, 650);
  };

  // A short highlight whenever the activity changes, so edits from anywhere are visible.
  const [flash, setFlash] = useState(false);
  const seenRevision = useRef(activity.revision);
  const seenSeconds = useRef(confirmedTotal);
  useEffect(() => {
    if (seenRevision.current === activity.revision && seenSeconds.current === confirmedTotal) return undefined;
    seenRevision.current = activity.revision;
    seenSeconds.current = confirmedTotal;
    setFlash(true);
    const timer = window.setTimeout(() => setFlash(false), 900);
    return () => window.clearTimeout(timer);
  }, [activity.revision, confirmedTotal]);

  const daySourceIds = dayEvidence.filter((evidence) => !sourceProps.pinnedIds.has(evidence.id)).map((evidence) => evidence.id);

  return (
    <article className={cn('activity-card border-t border-border', open && 'is-open bg-muted', !included && 'is-left-out', flash && 'animate-flash')} data-activity-id={activity.id}>
      <div className="activity-head group/row flex items-center">
        <button
          type="button"
          className={cn('activity-row flex min-h-10 min-w-0 flex-1 items-center gap-3 py-2 pl-2 text-left', !open && 'hover:bg-accent/60')}
          aria-expanded={open}
          aria-controls={fieldId('editor')}
          onClick={() => onOpenChange(!open)}
        >
          <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform duration-150', open && 'rotate-90')} aria-hidden="true" />
          <span className={cn('size-[7px] shrink-0 rounded-full transition-opacity', !included && 'opacity-40')} style={{ background: color }} aria-hidden="true" />
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('activity-title truncate text-[13px]', !included && 'text-faint line-through decoration-faint/60')}>{activity.title}</span>
            {activity.blocker && <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-label={t('activity.blocker')} />}
          </span>
          <span className="hidden w-[170px] shrink-0 items-center gap-1.5 truncate text-muted-foreground @2xl:flex">
            <span className="truncate">{activity.project ?? t('activity.noProject')}</span>
            {activity.client && <span className="client-chip truncate text-faint" data-client-id={clientEntity?.id ?? ''}>{activity.client}</span>}
          </span>
          <span className="w-[76px] shrink-0">
            {activity.issue
              ? <span className="issue-chip rounded-[4px] bg-accent px-1.5 font-mono text-[11.5px] leading-[18px] text-muted-foreground" title={activity.issueTitle ? `${activity.issue}: ${activity.issueTitle}` : undefined}>{activity.issue}</span>
              : <span className="unmatched-chip inline-flex items-center gap-1 text-[12px] text-warning"><Link2 className="size-3.5" />{t('activity.noIssueShort')}</span>}
          </span>
        </button>
        {included ? (
          <span className="time-cell flex w-[96px] shrink-0 items-center justify-end pr-2">
            <button type="button" aria-label={t('work.lessTime')} disabled={busy || localBusy} onClick={() => quickStep(-900)}
              className="time-step inline-flex size-5 items-center justify-center rounded text-faint opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100">
              <Minus className="size-3" />
            </button>
            <span
              className={cn('activity-time w-[52px] text-right font-medium tabular', unconfirmed && pendingSeconds === null && 'font-normal text-faint', overlap && 'text-warning')}
              title={unconfirmed && pendingSeconds === null ? t('activity.proposedOnly') : undefined}
            >
              {shownSeconds > 0 ? `${formatCompactDuration(shownSeconds)}${unconfirmed && pendingSeconds === null ? '?' : ''}` : '—'}
            </span>
            <button type="button" aria-label={t('work.moreTime')} disabled={busy || localBusy} onClick={() => quickStep(900)}
              className="time-step inline-flex size-5 items-center justify-center rounded text-faint opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100">
              <Plus className="size-3" />
            </button>
          </span>
        ) : (
          <span className="flex w-[96px] shrink-0 justify-end pr-2">
            <Button variant="ghost" size="sm" className="include-button" aria-label={t('work.includeAria', { title: activity.title })} disabled={busy || daySourceIds.length === 0}
              onClick={() => onSetIncluded(daySourceIds, true)}>
              <Plus />{t('work.include')}
            </Button>
          </span>
        )}
      </div>

      {!open && (activity.context || activity.blocker) && (
        <p className="activity-notes -mt-1.5 truncate pb-2 pl-[45px] pr-24 text-[12px] text-faint">
          {activity.blocker ? <span className="blocker-line">{t('activity.blocker')} {activity.blocker}</span> : <span className="context-line">{activity.context}</span>}
        </p>
      )}

      {open && (
        <ul className="activity-sources animate-expand grid grid-cols-[minmax(0,1fr)] gap-px pb-2 pl-[37px] pr-3" aria-label={t('work.sources')}>
          {dayEvidence.map((evidence) => (
            <SourceRow key={evidence.id} evidence={evidence} timezone={profile.timezone} busy={busy} {...sourceProps} />
          ))}
          {dayEvidence.length === 0 && <li className="px-1.5 py-1 text-[12.5px] text-faint">{t('work.addedByYou')}</li>}
        </ul>
      )}

      {open && (
        <form
          id={fieldId('editor')}
          className="activity-editor animate-expand grid gap-5 border-t border-border/60 pb-4 pl-[45px] pr-3 pt-3 @2xl:grid-cols-[minmax(0,1fr)_220px]"
          onSubmit={(event) => { event.preventDefault(); void save(); }}
          onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onOpenChange(false); } }}
        >
          <div className="@container/fields grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={fieldId('title')}>{t('activity.titleInOutputs')}</Label>
              <Input id={fieldId('title')} required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </div>
            <div className="grid gap-3 @xs/fields:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor={fieldId('status')}>{t('activity.outcomeStatus')}</Label>
                <Select value={draft.status} onValueChange={(value) => setDraft({ ...draft, status: value as ActivityStatus })}>
                  <SelectTrigger id={fieldId('status')} aria-label={t('activity.outcomeStatus')}><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUSES.map((status) => <SelectItem key={status} value={status}>{t(`status.${status}` as 'status.drafted')}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={fieldId('issue')}>{t('activity.issue')}</Label>
                <Input id={fieldId('issue')} className="font-mono text-[12.5px]" value={draft.issue} placeholder={t('activity.issuePlaceholder')} onChange={(event) => setDraft({ ...draft, issue: event.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 @xs/fields:grid-cols-2 @md/fields:grid-cols-3">
              <ActivityContextFields
                clients={clients}
                projects={projects}
                idPrefix={fieldId('ctx')}
                value={{ client: draft.client, project: draft.project, clientId: draft.clientId, projectId: draft.projectId, role: draft.role }}
                onChange={(context) => setDraft({ ...draft, ...context })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={fieldId('context')}>{t('activity.contextField')}</Label>
              <Textarea id={fieldId('context')} rows={2} value={draft.context} onChange={(event) => setDraft({ ...draft, context: event.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={fieldId('blocker')}>{t('activity.blockerField')}</Label>
              <Textarea id={fieldId('blocker')} rows={1} className={cn(draft.blocker && 'border-warning/40 bg-warning/5')} value={draft.blocker} onChange={(event) => setDraft({ ...draft, blocker: event.target.value })} />
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 text-[12.5px] text-secondary-foreground">
                <Checkbox id={fieldId('private')} aria-label={t('activity.markPrivate')} checked={draft.private} onCheckedChange={(value) => setDraft({ ...draft, private: value === true })} />
                {t('activity.markPrivate')}
              </label>
              <label className="inline-flex items-center gap-2 text-[12.5px] text-secondary-foreground">
                <Checkbox id={fieldId('excluded')} aria-label={t('activity.exclude')} checked={draft.excluded} onCheckedChange={(value) => setDraft({ ...draft, excluded: value === true })} />
                {t('activity.exclude')}
              </label>
            </div>
            <p className="confidence-line text-[12px] leading-relaxed text-muted-foreground">
              <span className="text-faint">{t('activity.whyGrouped')}</span> {activity.confidenceReason}
            </p>
          </div>

          <div className="grid min-w-0 content-start gap-3">
            {entries.length > 1 && (
              <div className="grid gap-1.5">
                <Label htmlFor={fieldId('entry')}>{t('activity.timeEntry')}</Label>
                <Select value={entryId} onValueChange={setEntryId}>
                  <SelectTrigger id={fieldId('entry')} aria-label={t('activity.timeEntry')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {entries.map((entry, index) => <SelectItem key={entry.id} value={entry.id}>{t('activity.entryOption', { index: index + 1, date: entry.workDate, origin: entry.origin })}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor={fieldId('minutes')}>{t('activity.actualMinutes')}</Label>
              <div className="flex h-8 items-center rounded-md border border-input focus-within:border-ring focus-within:shadow-[0_0_0_3px_var(--brand-soft)]">
                <button type="button" aria-label={t('activity.lessTime')} onClick={() => stepMinutes(-15)} className="inline-flex h-full w-8 items-center justify-center text-muted-foreground hover:text-foreground"><Minus className="size-3.5" /></button>
                <input
                  id={fieldId('minutes')}
                  aria-label={t('activity.actualMinutes')}
                  type="number"
                  min="0"
                  step="0.5"
                  value={minutes}
                  placeholder={t('activity.minutesPlaceholder')}
                  onChange={(event) => setMinutes(event.target.value)}
                  className="h-full min-w-0 flex-1 bg-transparent text-center font-semibold tabular [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button type="button" aria-label={t('activity.moreTime')} onClick={() => stepMinutes(15)} className="inline-flex h-full w-8 items-center justify-center text-muted-foreground hover:text-foreground"><Plus className="size-3.5" /></button>
              </div>
              <div className="flex flex-wrap gap-1">
                {PRESETS.map((preset) => (
                  <button key={preset} type="button" onClick={() => setMinutes(String(preset))} className={cn('rounded-[4px] bg-accent px-1.5 text-[11.5px] leading-5 text-muted-foreground tabular hover:text-foreground', Number(minutes) === preset && 'bg-brand-soft text-brand')}>
                    {formatCompactDuration(preset * 60)}
                  </button>
                ))}
              </div>
              <p className="text-[12px] text-faint">
                {t('activity.proposedLine', { duration: proposedTotal > 0 ? formatDuration(proposedTotal, locale) : t('common.none') })}
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={fieldId('workdate')}>{t('activity.workDate')}</Label>
              <DatePicker id={fieldId('workdate')} ariaLabel={t('activity.workDate')} value={workDate} onChange={setWorkDate} timezone={profile.timezone} locale={locale} clearable={false} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor={fieldId('start')}>{t('activity.startOptional')}</Label>
                <Input id={fieldId('start')} type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={fieldId('billability')}>{t('activity.billability')}</Label>
                <Select value={billability} onValueChange={(value) => setBillability(value as Billability)}>
                  <SelectTrigger id={fieldId('billability')} aria-label={t('activity.billability')}><SelectValue /></SelectTrigger>
                  <SelectContent>{BILLABILITY.map((value) => <SelectItem key={value} value={value}>{t(`billability.${value}` as 'billability.UNDECIDED')}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {overlap && <p className="text-[12px] text-warning">{t('activity.overlapUnresolved')}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 @2xl:col-span-2">
            <Button type="submit" variant="primary" size="sm" disabled={localBusy || busy || (!detailsChanged && !timeChanged && !unconfirmed)}>
              {unconfirmed && !detailsChanged ? t('activity.confirmActualTime') : t('activity.saveChanges')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { setDraft(draftFrom(activity)); resetTime(); onOpenChange(false); }}>{t('activity.closeEditor')}</Button>
            <span className="text-[12px] text-faint">{t('activity.originalStored')}</span>
          </div>

          <Disclosure title={t('activity.advanced')} className="border-transparent @2xl:col-span-2" summaryClassName="px-0 py-1 text-[12.5px]" contentClassName="px-0 pb-0 pt-2">
            <div className="space-y-4">
              {entries.length > 0 && (
                <div className="time-entries">
                  <h4 className="text-[12px] font-medium text-faint">{t('activity.timeEntriesSummary', { count: entries.length })}</h4>
                  <ul className="time-entry-list mt-1.5 divide-y divide-border rounded-md border border-border text-[12.5px] text-muted-foreground">
                    {entries.map((entry) => (
                      <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5">
                        <span className="text-secondary-foreground">{entry.workDate} · {entry.origin}</span>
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
                <div className="split-merge grid gap-4 @xl:grid-cols-2">
                  <fieldset className="grid content-start gap-2">
                    <legend className="mb-1.5 text-[12px] font-medium text-faint">{singleThread ? t('activity.moveExcerpts') : t('activity.moveEvidence')}</legend>
                    {singleThread && splitPartOptions.map((part) => (
                      <label key={part.id} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-secondary-foreground">
                        <Checkbox
                          aria-label={`${part.actor} · ${part.text.slice(0, 60)}`}
                          checked={splitIds.has(part.id)}
                          onCheckedChange={(value) => setSplitIds((current) => { const next = new Set(current); if (value === true) next.add(part.id); else next.delete(part.id); return next; })}
                          className="mt-0.5"
                        />
                        <span><span className="text-faint">{part.actor}</span> {part.text.slice(0, 90)}{part.text.length > 90 ? '…' : ''}</span>
                      </label>
                    ))}
                    {!singleThread && activity.evidence.map((evidence) => (
                      <label key={evidence.id} className="flex items-start gap-2 text-[12.5px] text-secondary-foreground">
                        <Checkbox
                          aria-label={evidence.title}
                          checked={splitIds.has(evidence.id)}
                          onCheckedChange={(value) => setSplitIds((current) => { const next = new Set(current); if (value === true) next.add(evidence.id); else next.delete(evidence.id); return next; })}
                          className="mt-0.5"
                        />
                        {evidence.title}
                      </label>
                    ))}
                    <Input aria-label={t('activity.newTitlePlaceholder')} placeholder={t('activity.newTitlePlaceholder')} value={splitTitle} onChange={(event) => setSplitTitle(event.target.value)} />
                    <Button variant="secondary" size="sm" className="justify-self-start" disabled={!splitValid || localBusy} onClick={() => { void split(); }}>
                      {singleThread ? t('activity.splitExcerpts') : t('activity.splitEvidence')}
                    </Button>
                  </fieldset>
                  <fieldset className="grid content-start gap-2">
                    <legend className="mb-1.5 text-[12px] font-medium text-faint">{t('activity.mergeInto')}</legend>
                    <Select value={mergeTarget || undefined} onValueChange={setMergeTarget}>
                      <SelectTrigger aria-label={t('activity.mergeTarget')}><SelectValue placeholder={t('activity.chooseTarget')} /></SelectTrigger>
                      <SelectContent>
                        {activity.mergeOptions?.filter((option) => option.id !== activity.id).map((option) => (
                          <SelectItem key={option.id} value={option.id}>{t('activity.mergeOption', { title: option.title, issue: option.issue ?? t('activity.noTicketShort') })}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button variant="secondary" size="sm" className="justify-self-start" disabled={!mergeTarget || localBusy} onClick={() => { void merge(); }}>{t('activity.mergeButton')}</Button>
                    <p className="text-[12px] leading-relaxed text-faint">{t('activity.mergeNote')}</p>
                  </fieldset>
                </div>
              )}
              <p className="revision text-[12px] text-faint">{t('activity.revision', { revision: activity.revision })}</p>
            </div>
          </Disclosure>
        </form>
      )}
    </article>
  );
}

function ManualAdd({ profileId, timezone, date, clients, projects, defaultClientId, defaultProjectId, onClose, onChanged, onError, onToast }: {
  profileId: string; timezone: string; date: string; clients: Client[]; projects: Project[];
  defaultClientId: string | null; defaultProjectId: string | null;
  onClose: () => void;
  onChanged: (extra?: string[]) => Promise<void>;
  onError: (message: string) => void; onToast: (message: string) => void;
}) {
  const { t, locale } = useI18n();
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
      onClose();
      await onChanged(created.evidence.map((evidence) => evidence.id));
      onToast(t('activity.manualToast'));
    } catch (error) { onError(error instanceof Error ? error.message : t('activity.manualAddError')); }
    finally { setBusy(false); }
  };
  return (
    <form className="manual-form grid gap-3 border-t border-border bg-muted px-2 pb-4 pl-[27px] pt-3 @lg:grid-cols-6" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="grid gap-1.5 @lg:col-span-4">
        <Label htmlFor="manual-title">{t('activity.manualTitle')}</Label>
        <Input id="manual-title" required autoFocus placeholder={t('activity.manualPlaceholder')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
      </div>
      <div className="grid gap-1.5 @lg:col-span-2">
        <Label htmlFor="manual-minutes">{t('activity.minutesOptional')}</Label>
        <Input id="manual-minutes" type="number" min="0" step="0.5" value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })} />
      </div>
      <div className="grid gap-1.5 @lg:col-span-2">
        <Label htmlFor="manual-status">{t('activity.outcome')}</Label>
        <Select value={form.status} onValueChange={(value) => setForm({ ...form, status: value as ActivityStatus })}>
          <SelectTrigger id="manual-status" aria-label={t('activity.outcome')}><SelectValue /></SelectTrigger>
          <SelectContent>{STATUSES.map((status) => <SelectItem key={status} value={status}>{t(`status.${status}` as 'status.drafted')}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5 @lg:col-span-2">
        <Label htmlFor="manual-date">{t('activity.workDate')}</Label>
        <DatePicker id="manual-date" ariaLabel={t('activity.workDate')} value={form.workDate} onChange={(value) => setForm({ ...form, workDate: value })} timezone={timezone} locale={locale} clearable={false} />
      </div>
      <div className="grid gap-1.5 @lg:col-span-2">
        <Label htmlFor="manual-issue">{t('activity.issueOptional')}</Label>
        <Input id="manual-issue" className="font-mono text-[12.5px]" value={form.issue} onChange={(event) => setForm({ ...form, issue: event.target.value })} />
      </div>
      <div className="grid gap-3 @lg:col-span-6 @lg:grid-cols-3">
        <ActivityContextFields
          clients={clients}
          projects={projects}
          idPrefix="manual-ctx"
          value={{ client: form.client, project: form.project, clientId: form.clientId, projectId: form.projectId, role: form.role }}
          onChange={(context) => setForm({ ...form, ...context })}
        />
      </div>
      <div className="flex items-center gap-2 @lg:col-span-6">
        <Button type="submit" variant="primary" size="sm" disabled={busy}>{t('activity.addActivity')}</Button>
        <Button variant="ghost" size="sm" onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

export function ActivityPanel({
  state, selectedIds, selectedParts, pinnedIds, date, busy, colors, openId, onOpenIdChange, onSetEvidence, onTogglePart, onDeleteEvidence,
  onChanged, onError, onToast,
}: PanelProps) {
  const { t, locale } = useI18n();
  const [adding, setAdding] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [inspected, setInspected] = useState<Record<string, InspectState>>({});
  const conversationTrigger = useRef<HTMLElement | null>(null);
  const sources = useMemo(() => new Map(state.sources.map((source) => [source.id, source])), [state.sources]);
  const threadIds = useMemo(() => new Set(state.threads.map((evidence) => evidence.id)), [state.threads]);
  const includedIds = useMemo(() => new Set(state.includedActivityIds), [state.includedActivityIds]);
  const inDay = (activity: Activity): boolean => activity.evidence.some((evidence) => threadIds.has(evidence.id)) || activity.timeEntries.length > 0;
  const dayActivities = state.activities.filter(inDay);
  const included = dayActivities.filter((activity) => includedIds.has(activity.id));
  const leftOut = dayActivities.filter((activity) => !includedIds.has(activity.id) && !activity.excluded && !activity.private
    && activity.evidence.some((evidence) => threadIds.has(evidence.id) && !pinnedIds.has(evidence.id)));
  const listed = [...included, ...leftOut];
  const excluded = dayActivities.filter((activity) => activity.excluded || activity.private);
  const linked = new Set(state.activities.flatMap((activity) => activity.evidence.map((evidence) => evidence.id)));
  const orphans = state.threads.filter((evidence) => !linked.has(evidence.id));
  const mergeOptions = included.map((activity) => ({ id: activity.id, title: activity.title, issue: activity.issue }));
  const summary = state.summary;
  const colorFor = (activity: Activity): string => activity.project ? colors.get(activity.project) ?? UNASSIGNED_COLOR : UNASSIGNED_COLOR;

  useEffect(() => { setAdding(false); setShowHidden(false); setConversationId(null); }, [date, state.profile.id]);

  const toggleEvidence = (evidenceId: string, checked: boolean): void => onSetEvidence([evidenceId], checked);

  const inspect = async (id: string): Promise<void> => {
    setInspected((current) => ({ ...current, [id]: 'loading' }));
    try {
      const body = await api<{ source?: { excerpt: string; locator: string } }>(`/api/evidence/${encodeURIComponent(id)}/source?profileId=${encodeURIComponent(state.profile.id)}`);
      if (!body.source) throw new Error('Source unavailable');
      setInspected((current) => ({ ...current, [id]: body.source! }));
    } catch {
      setInspected((current) => ({ ...current, [id]: 'error' }));
    }
  };

  const sourceProps: SourceProps = {
    sources, selectedIds, pinnedIds, onToggleEvidence: toggleEvidence,
    onOpenConversation: (id, trigger) => { conversationTrigger.current = trigger; setConversationId(id); },
    onInspect: (id) => { void inspect(id); },
    onDeleteEvidence,
  };
  const conversation = conversationId ? state.threads.find((evidence) => evidence.id === conversationId) ?? null : null;
  const sourceLabel = (type: string | undefined): string => type ? t(`source.type.${type}` as 'source.type.text') : t('threads.sourceFallback');

  return (
    <section className="activities-panel" id="step-review" aria-labelledby="activities-heading">
      <SectionHeading
        id="activities-heading"
        title={t('work.title')}
        meta={(
          <>
            <span className="count-chip text-faint tabular">{included.length}</span>
            {leftOut.length > 0 && <span className="left-out-count ml-1 text-[12px] text-faint">{leftOut.length === 1 ? t('work.leftOutOne') : t('work.leftOut', { count: leftOut.length })}</span>}
            {summary.unmatchedIssues > 0 && (
              <span className="ml-1.5 inline-flex items-center gap-1 text-[12px] text-warning">
                <AlertTriangle className="size-3.5" />{t('activity.unmatchedCount', { count: summary.unmatchedIssues })}
              </span>
            )}
            {summary.unresolvedOverlapSeconds > 0 && (
              <span className="ml-1.5 text-[12px] text-warning">{t('activity.overlapCount', { duration: formatDuration(summary.unresolvedOverlapSeconds, locale) })}</span>
            )}
          </>
        )}
      >
        <Button variant="ghost" size="sm" onClick={() => setAdding((value) => !value)} aria-expanded={adding}>
          {adding ? <X /> : <Plus />}
          {adding ? t('activity.closeManual') : t('activity.addManual')}
        </Button>
      </SectionHeading>

      {state.warnings.length > 0 && (
        <ul className="warning-stack mb-2 space-y-0.5 text-[12px] leading-relaxed text-warning" role="status">
          {state.warnings.map((warning) => <li key={warning} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{warning}</li>)}
        </ul>
      )}

      {state.missedItems.length > 0 && (
        <div className="missed-queue mb-2 border-l-2 border-warning/50 pl-3 text-[12.5px]">
          <strong className="font-medium">{t('activity.missedTitle', { count: state.missedItems.length })}</strong>
          <p className="text-muted-foreground">{t('activity.missedBody')}</p>
          <ul className="mt-1 text-secondary-foreground">
            {state.missedItems.map((item) => <li key={item.id}>{item.title} <span className="text-faint">{formatLocal(item.timestamp, state.profile.timezone, locale)}</span></li>)}
          </ul>
        </div>
      )}

      <div className="activity-list border-b border-border">
        {listed.length === 0 && !adding && (
          <div className="empty-state border-t border-border px-2 py-6 text-center">
            <strong className="block text-[13px] font-medium text-foreground">{t('activity.emptyTitle')}</strong>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t('activity.emptyBody')}</p>
          </div>
        )}
        {listed.map((activity) => (
          <ActivityRow
            key={activity.id}
            activity={{ ...activity, mergeOptions }}
            profile={state.profile}
            clients={state.clients}
            projects={state.projects}
            date={date}
            busy={busy}
            color={colorFor(activity)}
            open={openId === activity.id}
            included={includedIds.has(activity.id)}
            dayEvidence={activity.evidence.filter((evidence) => threadIds.has(evidence.id))}
            sourceProps={sourceProps}
            onSetIncluded={onSetEvidence}
            onOpenChange={(open) => onOpenIdChange(open ? activity.id : null)}
            onChanged={onChanged}
            onError={onError}
            onToast={onToast}
          />
        ))}
        {adding && (
          <ManualAdd profileId={state.profile.id} timezone={state.profile.timezone} date={date}
            clients={state.clients} projects={state.projects}
            defaultClientId={state.filters.clientId} defaultProjectId={state.filters.projectId}
            onClose={() => setAdding(false)} onChanged={onChanged} onError={onError} onToast={onToast} />
        )}
      </div>

      {orphans.length > 0 && (
        <div className="orphan-sources mt-5">
          <SectionHeading title={t('work.otherSources')} meta={<span className="text-faint tabular">{orphans.length}</span>} />
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
            {orphans.map((evidence) => <SourceRow key={evidence.id} evidence={evidence} timezone={state.profile.timezone} busy={busy} {...sourceProps} />)}
          </ul>
        </div>
      )}

      {excluded.length > 0 && (
        <div className="hidden-work mt-3">
          <p className="flex items-center gap-2 px-2 text-[12.5px] text-faint">
            <Lock className="size-3.5" aria-hidden="true" />
            <span>{excluded.length === 1 ? t('work.hiddenOne') : t('work.hidden', { count: excluded.length })}</span>
            <button type="button" className="show-hidden font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" aria-expanded={showHidden} onClick={() => setShowHidden((value) => !value)}>
              {showHidden ? t('work.hide') : t('work.show')}
            </button>
          </p>
          {showHidden && (
            <div className="excluded-block animate-expand mt-2 border-y border-border">
              {excluded.map((activity) => (
                <div key={activity.id} className="excluded-row flex min-h-9 items-center gap-3 border-t border-border px-2 py-1.5 text-faint first:border-t-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-muted-foreground">{activity.title}</span>
                    <span className="block truncate text-[12px]">{activity.issue ? `${activity.issue} · ` : ''}{activity.confidenceReason}</span>
                  </span>
                  {activity.private && activity.excluded
                    ? <span className="pinned-label shrink-0 text-[12px]">{t('activity.pinnedExclusion')}</span>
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
          )}
        </div>
      )}

      {conversation && (
        <SnippetChatDialog
          key={conversation.id}
          evidence={conversation}
          state={state}
          sourceLabel={sourceLabel(sources.get(conversation.sourceId)?.type)}
          sourceType={sources.get(conversation.sourceId)?.type}
          checked={selectedIds.has(conversation.id)}
          pinned={pinnedIds.has(conversation.id)}
          busy={busy}
          allowedParts={selectedParts[conversation.id]}
          inspectState={inspected[conversation.id]}
          onTogglePart={onTogglePart}
          onToggleEvidence={toggleEvidence}
          onInspect={(id) => { void inspect(id); }}
          onClose={() => setConversationId(null)}
          returnFocusTo={conversationTrigger.current}
        />
      )}
    </section>
  );
}
