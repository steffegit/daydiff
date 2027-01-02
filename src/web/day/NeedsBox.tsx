import { CalendarPlus, Check, Clock3, FolderInput, Layers, Loader2, PenLine, Sparkles, Tag } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { NeedItem, ReviewState } from '../../contracts.js';
import { Button } from '../components/ui/button.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { formatCompactDuration, formatLocalTime } from '../time.js';
import { hasSuggestion } from './needs.js';

const CHOICES = [15, 30, 45, 60, 90, 120].map((minutes) => minutes * 60);
const ICONS: Record<NeedItem['kind'], ReactNode> = {
  time: <Clock3 className="size-3.5" />,
  issue: <Tag className="size-3.5" />,
  title: <PenLine className="size-3.5" />,
  rule: <FolderInput className="size-3.5" />,
  overlap: <Layers className="size-3.5" />,
  gap: <CalendarPlus className="size-3.5" />,
};

interface Props {
  state: ReviewState;
  needs: NeedItem[];
  busy: boolean;
  /** Bumped by the parent to draw the eye, e.g. when "Confirm day" is pressed too early. */
  nudge: number;
  confirmed: boolean;
  onAccept: (need: NeedItem, value?: { seconds?: number; issue?: string }) => Promise<void>;
  onAcceptAll: () => Promise<void>;
  onDismiss: (need: NeedItem) => Promise<void>;
  onShowActivity: (activityId: string) => void;
  /** The agent CLI suggestions go to, when AI suggestions are on and one is installed. */
  aiAgent?: string | null;
  aiBusy?: boolean;
  onSuggest?: () => Promise<void>;
}

function NeedRow({ need, state, busy, onAccept, onDismiss, onShowActivity }: {
  need: NeedItem; state: ReviewState; busy: boolean;
  onAccept: Props['onAccept']; onDismiss: Props['onDismiss']; onShowActivity: Props['onShowActivity'];
}) {
  const { t, locale } = useI18n();
  const [leaving, setLeaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [issue, setIssue] = useState('');
  const [choice, setChoice] = useState(1800);
  const timezone = state.profile.timezone;
  const duration = need.seconds ? formatCompactDuration(need.seconds) : '';

  /** Plays the row's exit, then runs the action (the row leaves when the day reloads). */
  const act = (run: () => Promise<void> | void): void => {
    setLeaving(true);
    window.setTimeout(() => { void Promise.resolve().then(run).catch(() => setLeaving(false)); }, 140);
  };

  let question = '';
  let why = '';
  let actions: ReactNode = null;
  if (need.kind === 'time') {
    question = t('needs.time.q', { title: need.title });
    if (need.seconds) {
      why = t('needs.time.whyProposed', { duration });
      actions = <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => onAccept(need))}>{t('needs.time.keep', { duration })}</Button>;
    } else {
      why = t('needs.time.whyNone');
      actions = (
        <>
          <span className="flex flex-wrap gap-1" role="radiogroup" aria-label={t('activity.actualMinutes')}>
            {CHOICES.map((seconds) => (
              <button key={seconds} type="button" role="radio" aria-checked={choice === seconds} onClick={() => setChoice(seconds)}
                className={cn('need-chip rounded-[4px] bg-accent px-1.5 text-[11.5px] leading-5 text-muted-foreground tabular transition-colors hover:text-foreground', choice === seconds && 'bg-brand-soft text-brand')}>
                {formatCompactDuration(seconds)}
              </button>
            ))}
          </span>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => onAccept(need, { seconds: choice }))}>{t('needs.time.keep', { duration: formatCompactDuration(choice) })}</Button>
        </>
      );
    }
  } else if (need.kind === 'issue') {
    question = t('needs.issue.q', { title: need.title });
    why = !need.issue
      ? t('needs.issue.whyNone')
      : need.basis === 'ai'
        ? need.reason ? t('needs.issue.whyAi', { reason: need.reason }) : t('needs.issue.whyAiPlain')
        : t(need.basis === 'calendar' ? 'needs.issue.whyCalendar' : 'needs.issue.whyEvidence', { issue: need.issue });
    actions = editing ? (
      <form className="flex items-center gap-1" onSubmit={(event) => { event.preventDefault(); if (issue.trim()) act(() => onAccept(need, { issue })); }}>
        <input
          autoFocus
          aria-label={t('needs.issue.inputAria', { title: need.title })}
          value={issue}
          onChange={(event) => setIssue(event.target.value.toUpperCase())}
          onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setEditing(false); } }}
          placeholder="APP-42"
          className="h-7 w-[104px] rounded-md border border-input bg-transparent px-2 font-mono text-[12px] uppercase placeholder:normal-case placeholder:text-faint focus:border-ring focus:outline-none"
        />
        <Button type="submit" variant="secondary" size="sm" disabled={busy || !issue.trim()}>{t('needs.issue.set')}</Button>
      </form>
    ) : (
      <>
        {need.issue && <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => onAccept(need))}>{t('needs.issue.use', { issue: need.issue })}</Button>}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(true)}>{t('needs.issue.other')}</Button>
        <Button variant="ghost" size="sm" onClick={() => act(() => onDismiss(need))}>{t('needs.issue.none')}</Button>
      </>
    );
  } else if (need.kind === 'title') {
    question = t('needs.title.q', { title: need.title });
    why = t('needs.title.why', { suggested: need.suggestedTitle ?? '', reason: need.reason ?? '' }).trim();
    actions = (
      <>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => onAccept(need))}>{t('needs.title.use')}</Button>
        <Button variant="ghost" size="sm" onClick={() => act(() => onDismiss(need))}>{t('needs.title.keep')}</Button>
      </>
    );
  } else if (need.kind === 'rule' && need.rule) {
    question = t('needs.rule.q', { folder: need.rule.label, project: need.rule.project });
    why = t('needs.rule.why', { count: need.rule.count, project: need.rule.project });
    actions = (
      <>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => onAccept(need))}>{t('needs.rule.always')}</Button>
        <Button variant="ghost" size="sm" onClick={() => act(() => onDismiss(need))}>{t('needs.rule.no')}</Button>
      </>
    );
  } else if (need.kind === 'overlap') {
    question = t('needs.overlap.q', { title: need.title, other: need.otherTitle ?? '', duration });
    why = t('needs.overlap.why');
    actions = (
      <>
        <Button variant="secondary" size="sm" onClick={() => { if (need.activityId) onShowActivity(need.activityId); }}>{t('needs.overlap.show')}</Button>
        <Button variant="ghost" size="sm" onClick={() => act(() => onDismiss(need))}>{t('needs.skip')}</Button>
      </>
    );
  } else {
    const time = need.startAt
      ? need.endAt ? `${formatLocalTime(need.startAt, timezone, locale)}–${formatLocalTime(need.endAt, timezone, locale)}` : formatLocalTime(need.startAt, timezone, locale)
      : '';
    question = t('needs.gap.q', { title: need.title });
    why = time ? t('needs.gap.why', { time }) : '';
    actions = (
      <>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => onAccept(need))}>{duration ? t('needs.gap.add', { duration }) : t('needs.gap.addPlain')}</Button>
        <Button variant="ghost" size="sm" onClick={() => act(() => onDismiss(need))}>{t('needs.gap.skip')}</Button>
      </>
    );
  }

  return (
    <li className={cn('need-row grid grid-cols-[22px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-2 px-3 py-2.5 sm:grid-cols-[22px_minmax(0,1fr)_auto] sm:items-center', leaving && 'is-leaving')} data-need={need.kind} data-need-id={need.id}>
      <span className="mt-px inline-flex size-[22px] items-center justify-center rounded-md bg-warning/10 text-warning sm:mt-0" aria-hidden="true">{ICONS[need.kind]}</span>
      <div className="min-w-0">
        <p className="text-[13px] leading-snug text-foreground">{question}</p>
        {why && <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{why}</p>}
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-1.5 sm:col-start-3 sm:justify-end">{actions}</div>
    </li>
  );
}

/**
 * The few questions only the user can answer before the day is done. Each one carries a
 * suggestion from the user's own sources when there is one; nothing applies until accepted.
 */
export function NeedsBox({ state, needs, busy, nudge, confirmed, onAccept, onAcceptAll, onDismiss, onShowActivity, aiAgent, aiBusy, onSuggest }: Props) {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const [shaking, setShaking] = useState(false);
  const hadNeeds = useRef(needs.length > 0);

  useEffect(() => {
    if (!nudge) return undefined;
    setShaking(true);
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const timer = window.setTimeout(() => setShaking(false), 420);
    return () => window.clearTimeout(timer);
  }, [nudge]);

  useEffect(() => { if (needs.length > 0) hadNeeds.current = true; }, [needs.length]);

  if (confirmed) return null;
  const suggestButton = aiAgent && onSuggest ? (
    <Button variant="ghost" size="sm" className="needs-suggest" disabled={busy || aiBusy} onClick={() => { void onSuggest(); }}>
      {aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}
      {aiBusy ? t('needs.ai.running', { agent: aiAgent }) : t('needs.ai.suggest', { agent: aiAgent })}
    </Button>
  ) : null;
  if (needs.length === 0) {
    // Only celebrate once something was actually answered on this day.
    if (!hadNeeds.current) return suggestButton ? <div className="mb-4 flex justify-end">{suggestButton}</div> : null;
    return (
      <section className="needs-clear animate-rise mb-6 flex items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-[13px]" aria-live="polite">
        <Check className="size-4 text-brand" aria-hidden="true" />
        <span className="font-medium">{t('needs.clearTitle')}</span>
        <span className="text-muted-foreground">{t('needs.clearBody')}</span>
      </section>
    );
  }
  const suggestions = needs.filter(hasSuggestion).length;
  return (
    <section ref={ref} className={cn('needs-box mb-6', shaking && 'animate-shake')} aria-labelledby="needs-heading">
      <div className="flex min-h-8 items-center gap-2 pb-1">
        <h2 id="needs-heading" className="text-[13px] font-semibold">{t('needs.title')}</h2>
        <span key={needs.length} className="needs-count animate-badge inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning/15 px-1.5 text-[11px] font-medium text-warning tabular">{needs.length}</span>
        <span className="flex-1" />
        {suggestButton}
        {suggestions > 1 && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => { void onAcceptAll(); }}>
            <Check />
            {t('needs.acceptAll')}
          </Button>
        )}
      </div>
      <ul className="needs-list divide-y divide-border overflow-hidden rounded-lg border border-warning/25 bg-warning/[0.03]">
        {needs.map((need) => (
          <NeedRow key={need.id} need={need} state={state} busy={busy} onAccept={onAccept} onDismiss={onDismiss} onShowActivity={onShowActivity} />
        ))}
      </ul>
    </section>
  );
}
