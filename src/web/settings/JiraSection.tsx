import { useEffect, useState } from 'react';
import type { JiraConnectionStatus, JiraDelivery, JiraPreflight } from '../../contracts.js';
import { api } from '../api.js';
import { useI18n } from '../i18n.js';
import { SettingsCard, SettingsDetails, SettingsNotice } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

export function JiraSection({ state, onError, onToast }: SettingsSectionProps) {
  const { t, locale } = useI18n();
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
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.jira.statusFailed'));
    }
  };

  useEffect(() => { void loadJira(); }, [state.profile.id]);

  const jiraAction = async (
    label: string,
    path: string,
    body: Record<string, unknown>,
    success?: (result: Record<string, unknown>) => string,
  ): Promise<void> => {
    setJiraBusy(true);
    try {
      const result = await api<Record<string, unknown>>(path, { method: 'POST', body: { profileId: state.profile.id, ...body } });
      await loadJira();
      onToast(success ? success(result) : label);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.jira.actionFailed'));
    } finally {
      setJiraBusy(false);
    }
  };

  const runPreflight = async (deliveryId: string): Promise<void> => {
    setJiraBusy(true);
    try {
      const result = await api<{ preflight: JiraPreflight }>('/api/jira/preflight', {
        method: 'POST', body: { profileId: state.profile.id, deliveryId },
      });
      setJiraPreflights((current) => ({ ...current, [deliveryId]: result.preflight }));
      await loadJira();
    } catch (error) {
      onError(error instanceof Error ? error.message : t('modal.preflightError'));
    } finally {
      setJiraBusy(false);
    }
  };

  const statusText = jiraStatus?.verified
    ? t('settings.jira.connected', { name: jiraStatus.account?.displayName ?? '', site: jiraStatus.account?.siteUrl ?? '' })
    : jiraStatus?.environmentConfigured
      ? t('settings.jira.configuredUnverified')
      : t('settings.jira.notConfigured');

  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.jira.intro')}</p>

      <SettingsCard title={t('settings.jira.connection')}>
        <div className="settings-status-row">
          <div className="settings-status-copy">
            <span className={`settings-status-dot ${jiraStatus?.verified ? 'is-ok' : jiraStatus?.environmentConfigured ? 'is-warn' : ''}`} aria-hidden="true" />
            <strong>{statusText}</strong>
          </div>
          <button
            type="button"
            className="secondary-button"
            disabled={jiraBusy || !jiraStatus?.environmentConfigured}
            onClick={() => {
              void jiraAction(t('modal.jiraVerifiedToast'), '/api/jira/verify', {}, (result) => (
                result.verified ? t('modal.jiraVerifiedToast') : t('modal.jiraIssuesToast')
              ));
            }}
          >
            {t('settings.jira.verify')}
          </button>
        </div>

        {!jiraStatus?.environmentConfigured && (
          <SettingsNotice tone="info" title={t('settings.jira.mock')}>
            {t('modal.mockNote', { command: 'npm run docker:jira:up', doc: 'docs/jira-integration.md' })}
          </SettingsNotice>
        )}

        {jiraStatus && (
          <div className="settings-kv-grid">
            <div className="settings-kv"><span>{t('modal.site')}</span><strong>{jiraStatus.baseUrl ?? t('modal.notConfigured')}</strong></div>
            <div className="settings-kv"><span>{t('modal.account')}</span><strong>{jiraStatus.account ? jiraStatus.account.displayName : t('modal.notVerified')}</strong></div>
            <div className="settings-kv"><span>{t('modal.timeTracking')}</span><strong>{jiraStatus.account ? (jiraStatus.account.timeTrackingEnabled ? t('modal.enabled') : t('modal.disabled')) : t('common.unknown')}</strong></div>
            <div className="settings-kv"><span>{t('modal.permissions')}</span><strong>{jiraStatus.account ? `${t('modal.browse', { value: jiraStatus.account.permissions.BROWSE_PROJECTS ? t('common.yes') : t('common.no') })} · ${t('modal.work', { value: jiraStatus.account.permissions.WORK_ON_ISSUES ? t('common.yes') : t('common.no') })}` : t('common.unknown')}</strong></div>
          </div>
        )}

        {jiraStatus && (jiraStatus.issues.length > 0 || jiraStatus.warnings.length > 0) && (
          <div className="warning-stack">
            {jiraStatus.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
            {jiraStatus.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}

        <SettingsDetails summary={t('settings.jira.technical')}>
          <p className="settings-muted">{t('modal.jiraNote', { base: 'JIRA_BASE_URL', email: 'JIRA_EMAIL', token: 'JIRA_API_TOKEN' })}</p>
          {jiraStatus?.account && (
            <div className="settings-kv-grid">
              <div className="settings-kv"><span>{t('modal.account')}</span><strong>{jiraStatus.account.accountId}</strong></div>
              {jiraStatus.account.timeZone && <div className="settings-kv"><span>{t('modal.userTimezone')}</span><strong>{jiraStatus.account.timeZone}</strong></div>}
            </div>
          )}
        </SettingsDetails>
      </SettingsCard>

      <SettingsCard title={t('settings.jira.draftsHeading')}>
        <div className="settings-form-actions">
          <button
            type="button"
            className="primary-button"
            disabled={jiraBusy || !jiraStatus?.verified}
            onClick={() => {
              void jiraAction(t('modal.prepareDraftsToast', { count: 0 }), '/api/jira/proposals', { selectionId: state.selection.id, locale }, (result) => (
                t('settings.jira.prepared', { count: (result.deliveries as unknown[] | undefined)?.length ?? 0 })
              ));
            }}
          >
            {t('settings.jira.prepare')}
          </button>
          <span className="settings-field-hint">{t('settings.jira.prepareHint')}</span>
        </div>

        {jiraDeliveries.length === 0 && <p className="settings-muted">{t('settings.jira.noDrafts')}</p>}
        <div className="jira-delivery-list">
          {jiraDeliveries.map((delivery) => {
            const preflight = jiraPreflights[delivery.id];
            return (
              <article key={delivery.id} className="jira-delivery-card">
                <div className="source-card-head">
                  <strong>{delivery.issueKey} · {delivery.operation === 'UPDATE' ? t('modal.correction') : t('modal.newWorklog')} · {t('modal.minutesShort', { minutes: Math.round(delivery.durationSeconds / 60) })}</strong>
                  <span className={`state-badge jira-state-${delivery.state.toLowerCase()}`}>{delivery.state}</span>
                </div>
                <p>{delivery.description}</p>
                <div className="jira-meta-grid">
                  <span><strong>{t('modal.destination')}</strong> {delivery.destination}</span>
                  <span><strong>{t('modal.account')}</strong> {delivery.accountId}</span>
                  <span><strong>{t('modal.started')}</strong> {delivery.startedAt ?? t('modal.missingStart')}</span>
                  <span><strong>{t('modal.workDate')}</strong> {delivery.workDate}</span>
                  <span><strong>{t('modal.remoteId')}</strong> {delivery.remoteId ?? t('common.none')}</span>
                  <span><strong>{t('modal.approval')}</strong> {delivery.approvalTime ? `${delivery.approvedBy ?? 'local'} · ${delivery.approvalTime}` : t('modal.notApproved')}</span>
                </div>
                {delivery.lastError && <p className="error-inline"><strong>{delivery.lastErrorCode}</strong> · {delivery.lastError}</p>}
                <SettingsDetails summary={t('modal.exactPayload')}>
                  <div className="jira-meta-grid">
                    <span><strong>{t('modal.payloadDigest')}</strong> <code>{delivery.payloadDigest.slice(0, 16)}…</code></span>
                    <span><strong>{t('modal.attempts')}</strong> {delivery.attempts}</span>
                  </div>
                  <pre className="jira-payload">{JSON.stringify(delivery.payload, null, 2)}</pre>
                </SettingsDetails>
                {preflight && (
                  <div className={`jira-preflight ${preflight.eligible ? 'is-ok' : 'is-blocked'}`}>
                    <strong>{preflight.eligible ? t('settings.jira.preflightPassed') : t('settings.jira.preflightBlocked')}</strong>
                    {preflight.issue && <span> · {preflight.issue.key} {preflight.issue.summary} · {t('modal.remainingEstimate', { seconds: preflight.issue.remainingEstimateSeconds ?? t('common.unknown') })}</span>}
                    {preflight.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
                    {preflight.warnings.map((warning) => <p key={warning}>{warning}</p>)}
                    {preflight.remoteMatches.map((match) => <p key={match.id}>{t('modal.likelyRemoteMatch', { id: match.id, started: match.started, seconds: match.timeSpentSeconds })}</p>)}
                  </div>
                )}
                <div className="jira-actions">
                  <button type="button" className="text-button" disabled={jiraBusy} onClick={() => { void runPreflight(delivery.id); }}>
                    {t('settings.jira.preflight')}
                  </button>
                  {delivery.state === 'DRAFT' && (
                    <button
                      type="button"
                      className="primary-button compact"
                      disabled={jiraBusy}
                      onClick={() => { void jiraApprove(delivery.id); }}
                    >
                      {t('settings.jira.approve')}
                    </button>
                  )}
                  {delivery.state === 'APPROVED' && (
                    <button
                      type="button"
                      className="primary-button compact"
                      disabled={jiraBusy}
                      onClick={() => {
                        void jiraAction(t('modal.submitApproved'), '/api/jira/submit', { deliveryId: delivery.id }, (result) => (
                          result.outcome === 'SUBMITTED'
                            ? t('modal.submittedToast', { id: (result.delivery as JiraDelivery).remoteId ?? '' })
                            : t('modal.outcome', { outcome: String(result.outcome), message: result.error ? String((result.error as { message?: string }).message ?? '') : '' })
                        ));
                      }}
                    >
                      {t('settings.jira.submit')}
                    </button>
                  )}
                  {['UNKNOWN', 'SENDING', 'FAILED', 'APPROVED', 'DRAFT'].includes(delivery.state) && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={jiraBusy}
                      onClick={() => { void jiraAction(t('modal.reconciledToast'), '/api/jira/reconcile', { deliveryId: delivery.id }, () => t('modal.reconciledToast')); }}
                    >
                      {t('settings.jira.reconcile')}
                    </button>
                  )}
                  {(delivery.state === 'APPROVED' || delivery.state === 'DRAFT') && (delivery.lastErrorCode === 'REMOTE_MATCH' || preflight?.remoteMatches.length) && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={jiraBusy}
                      onClick={() => { void jiraAction(t('modal.linkedToast'), '/api/jira/reconcile', { deliveryId: delivery.id, linkExisting: true }, () => t('modal.linkedToast')); }}
                    >
                      {t('settings.jira.linkExisting')}
                    </button>
                  )}
                  {delivery.state === 'FAILED' && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={jiraBusy}
                      onClick={() => { void jiraAction(t('modal.reopenedToast'), '/api/jira/reopen', { deliveryId: delivery.id }); }}
                    >
                      {t('settings.jira.reopen')}
                    </button>
                  )}
                  {delivery.state === 'SUBMITTED' && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={jiraBusy}
                      onClick={() => { void jiraAction(t('modal.correctionToast'), '/api/jira/correction', { deliveryId: delivery.id, locale }, () => t('modal.correctionToast')); }}
                    >
                      {t('settings.jira.correction')}
                    </button>
                  )}
                  {['DRAFT', 'APPROVED', 'FAILED'].includes(delivery.state) && (
                    <button
                      type="button"
                      className="text-button danger"
                      disabled={jiraBusy}
                      onClick={() => { void jiraAction(t('modal.discardedToast'), '/api/jira/discard', { deliveryId: delivery.id }); }}
                    >
                      {t('settings.jira.discard')}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </SettingsCard>
    </div>
  );

  function jiraApprove(deliveryId: string): Promise<void> {
    return jiraAction(t('modal.approvedToast'), '/api/jira/approve', { deliveryId });
  }
}
