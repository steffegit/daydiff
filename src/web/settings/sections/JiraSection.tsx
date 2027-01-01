import { Link2, RefreshCw, Send, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { JiraConnectionStatus, JiraDelivery, JiraPreflight } from '../../../contracts.js';
import { api } from '../../api.js';
import { Badge } from '../../components/ui/badge.js';
import { Button } from '../../components/ui/button.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { useI18n } from '../../i18n.js';
import { SectionHeader, SubHeading } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

const STATE_VARIANT: Record<string, 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  DRAFT: 'neutral', APPROVED: 'brand', SENDING: 'warning', SUBMITTED: 'success', UNKNOWN: 'warning', FAILED: 'danger', REJECTED: 'danger', SUPERSEDED: 'neutral',
};

export function JiraSection({ state, locale, onError, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const [jiraStatus, setJiraStatus] = useState<JiraConnectionStatus | null>(null);
  const [jiraDeliveries, setJiraDeliveries] = useState<JiraDelivery[]>([]);
  const [jiraPreflights, setJiraPreflights] = useState<Record<string, JiraPreflight>>({});
  const [jiraBusy, setJiraBusy] = useState(false);

  const loadJira = async (): Promise<void> => {
    try {
      const [status, deliveries] = await Promise.all([
        api<JiraConnectionStatus>(`/api/jira/status?profileId=${encodeURIComponent(state.profile.id)}`),
        api<{ deliveries: JiraDelivery[] }>(`/api/jira/deliveries?profileId=${encodeURIComponent(state.profile.id)}`),
      ]);
      setJiraStatus(status);
      setJiraDeliveries(deliveries.deliveries);
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.jiraStatusError')); }
  };

  useEffect(() => { void loadJira(); }, [state.profile.id]);

  const jiraAction = async (label: string, path: string, body: Record<string, unknown>, success?: (result: Record<string, unknown>) => string): Promise<void> => {
    setJiraBusy(true);
    try {
      const result = await api<Record<string, unknown>>(path, { method: 'POST', body: { profileId: state.profile.id, ...body } });
      await loadJira();
      onToast(success ? success(result) : label);
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.jiraActionError')); }
    finally { setJiraBusy(false); }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.jira.title')} subtitle={t('settings.jira.subtitle')} />

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <SubHeading>{t('settings.jira.connection')}</SubHeading>
        <p className="mb-4 text-[13.5px] leading-relaxed text-muted-foreground">
          {t('modal.jiraNote', { base: 'JIRA_BASE_URL', email: 'JIRA_EMAIL', token: 'JIRA_API_TOKEN' })}
        </p>
        <div className="policy-status flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <span className="text-[14px] font-medium">
            {jiraStatus?.verified
              ? t('modal.jiraVerified', { name: jiraStatus.account?.displayName ?? '', site: jiraStatus.account?.siteUrl ?? '' })
              : jiraStatus?.environmentConfigured
                ? t('modal.jiraEnvNotVerified')
                : t('modal.jiraNotConfigured')}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={jiraBusy || !jiraStatus?.environmentConfigured}
            onClick={() => { void jiraAction(t('modal.jiraVerifiedToast'), '/api/jira/verify', {}, (result) => (result.verified ? t('modal.jiraVerifiedToast') : t('modal.jiraIssuesToast'))); }}
          >
            <ShieldCheck />
            {t('modal.verifyConnection')}
          </Button>
        </div>

        {!jiraStatus?.environmentConfigured && (
          <div className="preview-access mt-3 rounded-lg border border-border bg-card p-4">
            <strong className="text-[13.5px] font-semibold">{t('modal.mockTitle')}</strong>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t('modal.mockNote', { command: 'npm run docker:jira:up', doc: 'docs/jira-integration.md' })}</p>
          </div>
        )}

        {jiraStatus && (
          <div className="jira-status-grid mt-4 grid gap-2.5 text-[13.5px] sm:grid-cols-2">
            <span className="rounded-lg border border-border bg-card px-3.5 py-2.5"><strong className="mr-1.5 text-muted-foreground">{t('modal.site')}</strong> {jiraStatus.baseUrl ?? t('modal.notConfigured')}</span>
            <span className="rounded-lg border border-border bg-card px-3.5 py-2.5"><strong className="mr-1.5 text-muted-foreground">{t('modal.account')}</strong> {jiraStatus.account ? `${jiraStatus.account.displayName} (${jiraStatus.account.accountId})` : t('modal.notVerified')}</span>
            <span className="rounded-lg border border-border bg-card px-3.5 py-2.5"><strong className="mr-1.5 text-muted-foreground">{t('modal.timeTracking')}</strong> {jiraStatus.account ? (jiraStatus.account.timeTrackingEnabled ? t('modal.enabled') : t('modal.disabled')) : t('common.unknown')}</span>
            <span className="rounded-lg border border-border bg-card px-3.5 py-2.5"><strong className="mr-1.5 text-muted-foreground">{t('modal.permissions')}</strong> {jiraStatus.account ? `${t('modal.browse', { value: jiraStatus.account.permissions.BROWSE_PROJECTS ? t('common.yes') : t('common.no') })} · ${t('modal.work', { value: jiraStatus.account.permissions.WORK_ON_ISSUES ? t('common.yes') : t('common.no') })}` : t('common.unknown')}</span>
            {jiraStatus.account?.timeZone && <span className="rounded-lg border border-border bg-card px-3.5 py-2.5"><strong className="mr-1.5 text-muted-foreground">{t('modal.userTimezone')}</strong> {jiraStatus.account.timeZone}</span>}
          </div>
        )}

        {jiraStatus && (jiraStatus.issues.length > 0 || jiraStatus.warnings.length > 0) && (
          <div className="warning-stack mt-3 space-y-1 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-3 text-[13px] text-warning">
            {jiraStatus.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
            {jiraStatus.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}

        <div className="form-actions mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            disabled={jiraBusy || !jiraStatus?.verified}
            onClick={() => { void jiraAction(t('modal.prepareDraftsToast', { count: 0 }), '/api/jira/proposals', { selectionId: state.selection.id, locale }, (result) => t('modal.prepareDraftsToast', { count: (result.deliveries as unknown[] | undefined)?.length ?? 0 })); }}
          >
            {t('modal.prepareDrafts')}
          </Button>
          <span className="text-[13px] text-muted-foreground">{t('modal.prepareDraftsNote')}</span>
        </div>
      </section>

      <section>
        <SubHeading>{t('settings.jira.drafts')}</SubHeading>
        {jiraDeliveries.length === 0 && <p className="text-[13.5px] text-muted-foreground">{t('modal.noDeliveries')}</p>}
        <div className="jira-delivery-list space-y-3">
          {jiraDeliveries.map((delivery) => {
            const preflight = jiraPreflights[delivery.id];
            return (
              <article key={delivery.id} className="jira-delivery-card rounded-xl border border-border bg-background/40 p-4 sm:p-5">
                <div className="source-card-head flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-[14.5px] font-semibold">{delivery.issueKey} · {delivery.operation === 'UPDATE' ? t('modal.correction') : t('modal.newWorklog')} · {t('modal.minutesShort', { minutes: Math.round(delivery.durationSeconds / 60) })}</strong>
                  <Badge variant={STATE_VARIANT[delivery.state] ?? 'neutral'} className={`state-badge jira-state-${delivery.state.toLowerCase()}`}>{delivery.state}</Badge>
                </div>
                <p className="mt-2 text-[14px] leading-relaxed text-secondary-foreground">{delivery.description}</p>
                <div className="jira-meta-grid mt-3 grid gap-2 text-[13px] text-muted-foreground sm:grid-cols-2">
                  <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.started')}</strong> {delivery.startedAt ?? t('modal.missingStart')}</span>
                  <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.workDate')}</strong> {delivery.workDate}</span>
                  <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.approval')}</strong> {delivery.approvalTime ? `${delivery.approvedBy ?? 'local'} · ${delivery.approvalTime}` : t('modal.notApproved')}</span>
                  <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.remoteId')}</strong> {delivery.remoteId ?? t('common.none')}</span>
                </div>
                {delivery.lastError && <p className="error-inline mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"><strong>{delivery.lastErrorCode}</strong> · {delivery.lastError}</p>}
                <Disclosure title={t('settings.jira.technical')} className="mt-3 bg-card/60" summaryClassName="px-3 py-2 text-[13px]">
                  <div className="jira-meta-grid grid gap-2 text-[12.5px] text-muted-foreground sm:grid-cols-2">
                    <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.destination')}</strong> <code className="break-all">{delivery.destination}</code></span>
                    <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.account')}</strong> {delivery.accountId}</span>
                    <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.payloadDigest')}</strong> <code>{delivery.payloadDigest.slice(0, 16)}…</code></span>
                    <span><strong className="mr-1.5 font-medium text-secondary-foreground">{t('modal.attempts')}</strong> {delivery.attempts}</span>
                  </div>
                  <p className="mt-3 text-[12.5px] font-medium text-secondary-foreground">{t('modal.exactPayload')}</p>
                  <pre className="jira-payload mt-1.5 max-h-[260px] overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-[12px] leading-relaxed">{JSON.stringify(delivery.payload, null, 2)}</pre>
                </Disclosure>
                {preflight && (
                  <div className={`jira-preflight mt-3 rounded-lg border px-3.5 py-3 text-[13px] leading-relaxed ${preflight.eligible ? 'is-ok border-success/30 bg-success/10 text-success' : 'is-blocked border-destructive/30 bg-destructive/10 text-destructive'}`}>
                    <strong>{preflight.eligible ? t('modal.preflightPassed') : t('modal.preflightBlocked')}</strong>
                    {preflight.issue && <span> · {preflight.issue.key} {preflight.issue.summary} · {t('modal.remainingEstimate', { seconds: preflight.issue.remainingEstimateSeconds ?? t('common.unknown') })}</span>}
                    {preflight.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
                    {preflight.warnings.map((warning) => <p key={warning}>{warning}</p>)}
                    {preflight.remoteMatches.map((match) => <p key={match.id}>{t('modal.likelyRemoteMatch', { id: match.id, started: match.started, seconds: match.timeSpentSeconds })}</p>)}
                  </div>
                )}
                <div className="jira-actions mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={jiraBusy}
                    onClick={async () => {
                      setJiraBusy(true);
                      try {
                        const result = await api<{ preflight: JiraPreflight }>('/api/jira/preflight', { method: 'POST', body: { profileId: state.profile.id, deliveryId: delivery.id } });
                        setJiraPreflights((current) => ({ ...current, [delivery.id]: result.preflight }));
                        await loadJira();
                      } catch (error) { onError(error instanceof Error ? error.message : t('modal.preflightError')); }
                      finally { setJiraBusy(false); }
                    }}
                  >
                    <Wrench />
                    {t('modal.preflight')}
                  </Button>
                  {delivery.state === 'DRAFT' && (
                    <Button variant="primary" size="sm" disabled={jiraBusy} onClick={() => { void jiraAction(t('modal.approvedToast'), '/api/jira/approve', { deliveryId: delivery.id }); }}>
                      {t('modal.approveDraft')}
                    </Button>
                  )}
                  {delivery.state === 'APPROVED' && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={jiraBusy}
                      onClick={() => { void jiraAction(t('modal.submitApproved'), '/api/jira/submit', { deliveryId: delivery.id }, (result) => result.outcome === 'SUBMITTED' ? t('modal.submittedToast', { id: (result.delivery as JiraDelivery).remoteId ?? '' }) : t('modal.outcome', { outcome: String(result.outcome), message: result.error ? String((result.error as { message?: string }).message ?? '') : '' })); }}
                    >
                      <Send />
                      {t('modal.submitApproved')}
                    </Button>
                  )}
                  {['UNKNOWN', 'SENDING', 'FAILED', 'APPROVED', 'DRAFT'].includes(delivery.state) && (
                    <Button variant="ghost" size="sm" disabled={jiraBusy} onClick={() => { void jiraAction(t('modal.reconciledToast'), '/api/jira/reconcile', { deliveryId: delivery.id }, () => t('modal.reconciledToast')); }}>
                      <RefreshCw />
                      {t('modal.reconcile')}
                    </Button>
                  )}
                  {(delivery.state === 'APPROVED' || delivery.state === 'DRAFT') && (delivery.lastErrorCode === 'REMOTE_MATCH' || preflight?.remoteMatches.length) && (
                    <Button variant="ghost" size="sm" disabled={jiraBusy} onClick={() => { void jiraAction(t('modal.linkedToast'), '/api/jira/reconcile', { deliveryId: delivery.id, linkExisting: true }, () => t('modal.linkedToast')); }}>
                      <Link2 />
                      {t('modal.linkExisting')}
                    </Button>
                  )}
                  {delivery.state === 'FAILED' && (
                    <Button variant="ghost" size="sm" disabled={jiraBusy} onClick={() => { void jiraAction(t('modal.reopenedToast'), '/api/jira/reopen', { deliveryId: delivery.id }); }}>
                      {t('modal.reopen')}
                    </Button>
                  )}
                  {delivery.state === 'SUBMITTED' && (
                    <Button variant="ghost" size="sm" disabled={jiraBusy} onClick={() => { void jiraAction(t('modal.correctionToast'), '/api/jira/correction', { deliveryId: delivery.id, locale }, () => t('modal.correctionToast')); }}>
                      {t('modal.prepareCorrection')}
                    </Button>
                  )}
                  {['DRAFT', 'APPROVED', 'FAILED'].includes(delivery.state) && (
                    <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={jiraBusy} onClick={() => { void jiraAction(t('modal.discardedToast'), '/api/jira/discard', { deliveryId: delivery.id }); }}>
                      {t('modal.discard')}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
