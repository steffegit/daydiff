import { Check, Copy, Loader2, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { JiraDelivery, JiraValidationIssue, Locale } from '../../contracts.js';
import { api } from '../api.js';
import { Button } from '../components/ui/button.js';
import { Checkbox } from '../components/ui/checkbox.js';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { formatCompactDuration, formatLocalTime } from '../time.js';

export type DayDelivery = JiraDelivery & { issues: JiraValidationIssue[] };

/** The day's Jira status, as shown on the header button and in the day list. */
export type JiraDayState = 'none' | 'draft' | 'waiting' | 'logged';

export function jiraDayState(deliveries: DayDelivery[]): JiraDayState {
  const live = deliveries.filter((delivery) => ['DRAFT', 'APPROVED', 'SUBMITTED', 'SENDING', 'UNKNOWN'].includes(delivery.state));
  if (live.length === 0) return 'none';
  if (live.some((delivery) => delivery.state === 'DRAFT')) return 'draft';
  if (live.some((delivery) => delivery.state !== 'SUBMITTED')) return 'waiting';
  return 'logged';
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileId: string;
  selectionId: string;
  timezone: string;
  locale: Locale;
  /** Included tasks without an issue key, so the dialog can say why they are not listed. */
  withoutIssue: number;
  onChanged: (deliveries: DayDelivery[]) => void;
  onError: (message: string) => void;
  onToast: (message: string) => void;
  /** The agent CLI that can post for the person, when AI suggestions are on. */
  aiAgent?: string | null;
}

/**
 * Approve the day's worklogs, then hand them to the user's own agent. Daydiff never talks to
 * Jira: the agent posts with its Jira MCP server and reports each one back as logged.
 */
export function JiraDialog({ open, onOpenChange, profileId, selectionId, timezone, locale, withoutIssue, onChanged, onError, onToast, aiAgent }: Props) {
  const { t } = useI18n();
  const [deliveries, setDeliveries] = useState<DayDelivery[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'approve' | 'handoff'>('approve');

  const load = async (): Promise<DayDelivery[] | null> => {
    try {
      const result = await api<{ deliveries: DayDelivery[] }>('/api/jira/day', { method: 'POST', body: { profileId, selectionId, locale } });
      setDeliveries(result.deliveries);
      onChanged(result.deliveries);
      return result.deliveries;
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.jira.loadFailed'));
      return null;
    }
  };

  useEffect(() => {
    if (!open) return;
    setDeliveries(null);
    void load().then((loaded) => {
      if (!loaded) return;
      setChosen(new Set(loaded.filter((delivery) => delivery.state === 'DRAFT' && delivery.issues.length === 0).map((delivery) => delivery.id)));
      setStep(loaded.some((delivery) => delivery.state === 'DRAFT') ? 'approve' : 'handoff');
    });
  }, [open, selectionId]);

  const drafts = useMemo(() => (deliveries ?? []).filter((delivery) => delivery.state === 'DRAFT'), [deliveries]);
  const waiting = useMemo(() => (deliveries ?? []).filter((delivery) => delivery.state === 'APPROVED'), [deliveries]);
  const logged = useMemo(() => (deliveries ?? []).filter((delivery) => delivery.state === 'SUBMITTED'), [deliveries]);
  const count = chosen.size;

  const approve = async (): Promise<void> => {
    setBusy(true);
    let failed = 0;
    for (const id of chosen) {
      try { await api('/api/jira/approve', { method: 'POST', body: { profileId, deliveryId: id } }); }
      catch { failed += 1; }
    }
    if (failed > 0) onError(t('jira.dialog.approveError'));
    await load();
    setStep('handoff');
    setBusy(false);
  };

  const [sending, setSending] = useState(false);
  const sendWithAgent = async (): Promise<void> => {
    if (!aiAgent) return;
    setSending(true);
    try {
      const result = await api<{ answer: string }>('/api/ai/jira', { method: 'POST', body: { profileId, locale } });
      await load();
      if (result.answer) onToast(result.answer);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('jira.agent.error', { agent: aiAgent }));
      await load();
    } finally { setSending(false); }
  };

  const prompt = t('jira.handoff.prompt', { profile: profileId });
  const copyPrompt = (): void => {
    void navigator.clipboard?.writeText(prompt);
    onToast(t('jira.handoff.copied'));
  };

  const row = (delivery: DayDelivery, selectable: boolean) => {
    const blocked = delivery.issues.length > 0;
    return (
      <li key={delivery.id} className={cn('jira-day-row grid grid-cols-[18px_72px_52px_44px_minmax(0,1fr)] items-center gap-x-3 px-4 py-2 text-[12.5px]', blocked && 'is-blocked')}>
        {selectable ? (
          <Checkbox
            aria-label={t('jira.dialog.include', { issue: delivery.issueKey })}
            checked={chosen.has(delivery.id)}
            disabled={blocked || busy}
            onCheckedChange={(value) => setChosen((current) => { const next = new Set(current); if (value === true) next.add(delivery.id); else next.delete(delivery.id); return next; })}
          />
        ) : delivery.state === 'SUBMITTED' ? <Check className="size-3.5 text-brand" aria-label={t('jira.state.logged')} /> : <span className="size-1.5 justify-self-center rounded-full bg-warning" aria-label={t('jira.state.approved')} />}
        <span className="font-mono text-[12px] text-secondary-foreground">{delivery.issueKey}</span>
        <span className="tabular">{formatCompactDuration(delivery.durationSeconds)}</span>
        <span className="text-muted-foreground tabular">{delivery.startedAt ? formatLocalTime(delivery.startedAt, timezone, locale) : '—'}</span>
        <span className="min-w-0">
          <span className="block truncate text-foreground">{delivery.description}</span>
          {blocked && <span className="block text-[12px] text-warning">{delivery.issues.map((issue) => issue.message).join(' ')}</span>}
          {delivery.state === 'SUBMITTED' && delivery.remoteId && <span className="block text-[12px] text-faint">{t('jira.done.worklog', { id: delivery.remoteId })}</span>}
        </span>
      </li>
    );
  };

  const allLogged = deliveries !== null && drafts.length === 0 && waiting.length === 0 && logged.length > 0;
  const title = deliveries === null
    ? t('jira.log')
    : allLogged ? t('jira.done.title')
      : step === 'approve' ? (drafts.length === 1 ? t('jira.dialog.titleOne') : t('jira.dialog.title', { count: drafts.length }))
        : waiting.length === 1 ? t('jira.handoff.titleOne') : t('jira.handoff.title', { count: waiting.length });
  const body = deliveries === null ? t('jira.dialog.loading')
    : allLogged ? t('jira.done.body')
      : step === 'approve' ? t('jira.dialog.body') : t('jira.handoff.body');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="jira-dialog w-[min(640px,calc(100vw-2rem))]" closeLabel={t('common.close')}>
        <header className="px-5 pb-3 pt-5 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{body}</DialogDescription>
        </header>

        <div key={`${step}-${deliveries === null}`} className="animate-fade-in min-h-0 overflow-y-auto">
          {deliveries === null && (
            <p className="flex items-center gap-2 px-5 pb-5 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t('jira.dialog.loading')}</p>
          )}
          {deliveries !== null && deliveries.length === 0 && <p className="px-5 pb-5 text-[12.5px] text-muted-foreground">{t('jira.dialog.empty')}</p>}

          {deliveries !== null && step === 'approve' && drafts.length > 0 && (
            <>
              <div className="grid grid-cols-[18px_72px_52px_44px_minmax(0,1fr)] gap-x-3 border-y border-border px-4 py-1.5 text-[11.5px] text-faint" aria-hidden="true">
                <span /><span>{t('jira.dialog.colIssue')}</span><span>{t('jira.dialog.colTime')}</span><span>{t('jira.dialog.colStart')}</span><span>{t('jira.dialog.colComment')}</span>
              </div>
              <ul className="divide-y divide-border">{drafts.map((delivery) => row(delivery, true))}</ul>
            </>
          )}

          {deliveries !== null && step === 'handoff' && !allLogged && waiting.length > 0 && (
            <div className="px-5 pb-4">
              {aiAgent && (
                <div className="mb-3 flex items-center gap-2">
                  <Button variant="primary" size="sm" className="jira-send-agent" disabled={sending} onClick={() => { void sendWithAgent(); }}>
                    {sending ? <Loader2 className="animate-spin" /> : <Send />}
                    {sending ? t('jira.agent.sending', { agent: aiAgent }) : t('jira.agent.send', { agent: aiAgent })}
                  </Button>
                </div>
              )}
              {aiAgent && <p className="mb-1.5 text-[12px] text-muted-foreground">{t('jira.agent.or')}</p>}
              <div className="jira-prompt flex items-start gap-3 rounded-lg border border-border bg-muted px-3 py-2.5">
                <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-secondary-foreground">{prompt}</p>
                <Button variant="secondary" size="sm" onClick={copyPrompt}><Copy />{t('common.copy')}</Button>
              </div>
            </div>
          )}

          {deliveries !== null && (step === 'handoff' || allLogged) && (waiting.length > 0 || logged.length > 0) && (
            <ul className="divide-y divide-border border-t border-border">{[...waiting, ...logged].map((delivery) => row(delivery, false))}</ul>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-border px-4 py-3">
          <span className="min-w-0 flex-1 text-[12px] text-faint">
            {step === 'approve' && withoutIssue > 0 && (withoutIssue === 1 ? t('jira.dialog.notListedOne') : t('jira.dialog.notListed', { count: withoutIssue }))}
            {step === 'handoff' && !allLogged && waiting.length > 0 && (waiting.length === 1 ? t('jira.handoff.waitingOne') : t('jira.handoff.waiting', { count: waiting.length }))}
          </span>
          {step === 'approve' && drafts.length > 0 ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
              <Button variant="primary" size="sm" className="jira-approve" disabled={busy || count === 0} onClick={() => { void approve(); }}>
                {busy ? <Loader2 className="animate-spin" /> : <Check />}
                {count === 1 ? t('jira.dialog.approveOne') : t('jira.dialog.approve', { count })}
              </Button>
            </>
          ) : (
            <Button variant="primary" size="sm" onClick={() => onOpenChange(false)}>{t('jira.done')}</Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
