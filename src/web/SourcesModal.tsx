import { useEffect, useRef, useState } from 'react';
import type { JiraConnectionStatus, JiraDelivery, JiraPreflight, PolicyDocument, ReviewState, SourceType } from '../contracts.js';
import type { StorageStats } from '../db/storage.js';
import { useI18n, type TranslationKey } from './i18n.js';
import { api } from './api.js';
import { ProvidersSettings } from './settings/ProvidersSettings.js';
import { formatLocal } from './time.js';

interface Props {
  state: ReviewState;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onPurged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

const IMPORT_TYPES: Array<{ value: string; label: string }> = [
  { value: 'activity-csv', label: 'Activity CSV' },
  { value: 'calendar-csv', label: 'Calendar CSV' },
  { value: 'text', label: 'Text / Markdown note' },
  { value: 'claude-code', label: 'Claude Code local history folder' },
  { value: 'codex', label: 'Codex local history folder' },
  { value: 'opencode', label: 'OpenCode local data directory' },
  { value: 'github-copilot', label: 'GitHub Copilot CLI session-state folder' },
  { value: 'pi', label: 'Pi local sessions folder' },
  { value: 'git', label: 'Local Git repository (read-only log)' },
  { value: 'issue-catalog', label: 'Issue catalog CSV' },
];

const TEMPLATE_POLICY: PolicyDocument = {
  schemaVersion: '1.0', version: 'LOCAL-1', entity: 'Your entity', reportingBasis: 'Management review estimate',
  effectiveFrom: '2027-01-01', reviewer: 'Controller name', sourceReference: 'Dated register reference',
  projects: [{ name: 'Project name', entity: 'Your entity', costCenter: 'COST-CENTER', budgetCategory: 'Budget category', phase: 'Phase', hourlyCostRate: '0', currency: 'RON' }],
  rules: [{ project: 'Project name', phase: 'Phase', activityPattern: 'pattern', from: '2027-01-01', to: '2027-12-31', suggestion: 'OPEX_CANDIDATE', rationale: 'Why the dated register supports this review candidate' }],
};

const TAB_ORDER = ['sources', 'providers', 'policy', 'jira', 'data'] as const;
type TabKey = (typeof TAB_ORDER)[number];


const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SourcesModal({ state, onClose, onChanged, onPurged, onError, onToast }: Props) {
  const { t, locale } = useI18n();
  const tabLabel = (value: TabKey): string => t(`modal.tab.${value}` as TranslationKey);
  const sourceTypeLabel = (value: string): string => t(`modal.import.${value}` as TranslationKey);
  const [tab, setTab] = useState<TabKey>('sources');
  const [jiraStatus, setJiraStatus] = useState<JiraConnectionStatus | null>(null);
  const [jiraDeliveries, setJiraDeliveries] = useState<JiraDelivery[]>([]);
  const [jiraPreflights, setJiraPreflights] = useState<Record<string, JiraPreflight>>({});
  const [jiraBusy, setJiraBusy] = useState(false);
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [type, setType] = useState('activity-csv');
  const [locator, setLocator] = useState('');
  const [hidden, setHidden] = useState(false);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<{ available: boolean; summary: string; wouldAccess: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [policyText, setPolicyText] = useState(JSON.stringify(TEMPLATE_POLICY, null, 2));
  const [policyVersion, setPolicyVersion] = useState<string | null>(null);
  const [before, setBefore] = useState('2026-01-01T00:00:00.000Z');
  const [purgeConfirm, setPurgeConfirm] = useState(false);
  const [candidates, setCandidates] = useState<Array<{ type: SourceType; locator: string; available: boolean; summary: string; wouldAccess: string[] }>>([]);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    void api<{ policy: PolicyDocument | null }>(`/api/policy?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => {
        if (result.policy) { setPolicyText(JSON.stringify(result.policy, null, 2)); setPolicyVersion(result.policy.version); }
        else setPolicyVersion(null);
      }).catch(() => undefined);
    void api<{ candidates: typeof candidates }>(`/api/discover?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => setCandidates(result.candidates)).catch(() => undefined);
  }, [state.profile.id]);

  useEffect(() => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => {
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
    };
  }, []);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    const inside = active instanceof Node && dialog.contains(active);
    if (event.shiftKey) {
      if (!inside || active === first) { event.preventDefault(); last.focus(); }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const count = TAB_ORDER.length;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = (index + count - 1) % count;
    else if (event.key === 'ArrowRight') next = (index + 1) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next === null) return;
    const nextTab = TAB_ORDER[next]!;
    event.preventDefault();
    setTab(nextTab);
    tabRefs.current[next]?.focus();
  };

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

  useEffect(() => { if (tab === 'jira') void loadJira(); }, [tab, state.profile.id]);
  useEffect(() => {
    if (tab !== 'data') return;
    void api<StorageStats>(`/api/storage?profileId=${encodeURIComponent(state.profile.id)}`).then(setStorage).catch(() => undefined);
  }, [tab, state.profile.id]);

  const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };
  const compact = async (vacuum: boolean): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ before: StorageStats; after: StorageStats }>('/api/storage/compact', { method: 'POST', body: { profileId: state.profile.id, vacuum } });
      setStorage(result.after);
      onToast(t(vacuum ? 'modal.vacuumedToast' : 'modal.optimizedToast', { before: formatBytes(result.before.totalBytes), after: formatBytes(result.after.totalBytes) }));
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.storageError')); }
    finally { setBusy(false); }
  };

  const jiraAction = async (label: string, path: string, body: Record<string, unknown>, success?: (result: Record<string, unknown>) => string): Promise<void> => {
    setJiraBusy(true);
    try {
      const result = await api<Record<string, unknown>>(path, { method: 'POST', body: { profileId: state.profile.id, ...body } });
      await loadJira();
      onToast(success ? success(result) : label);
      return;
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.jiraActionError')); }
    finally { setJiraBusy(false); }
  };

  const runPreview = async (): Promise<void> => {
    try {
      const result = await api<{ available: boolean; summary: string; wouldAccess: string[] }>('/api/preview-import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator },
      });
      setPreview(result);
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.previewError')); }
  };

  const runImport = async (): Promise<void> => {
    if (!consent) { onError(t('modal.consentError')); return; }
    setBusy(true);
    try {
      const result = await api<{ imported?: number; duplicates?: number; quarantined?: number; warnings?: string[] }>('/api/import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator, consent: true, hidden },
      });
      await onChanged();
      onToast(t('modal.importToast', { imported: result.imported ?? 0, duplicates: result.duplicates ?? 0, quarantined: result.quarantined ?? 0 }));
      setPreview(null);
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.importError')); }
    finally { setBusy(false); }
  };

  const importPolicy = async (): Promise<void> => {
    setBusy(true);
    try {
      const document = JSON.parse(policyText) as unknown;
      const result = await api<{ policyVersion: string; allocations: unknown[] }>('/api/policy/import', {
        method: 'POST', body: { profileId: state.profile.id, document },
      });
      setPolicyVersion(result.policyVersion);
      await onChanged();
      onToast(t('modal.policyImported', { version: result.policyVersion }));
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.policyImportError')); }
    finally { setBusy(false); }
  };

  const removePolicy = async (): Promise<void> => {
    if (!policyVersion) return;
    setBusy(true);
    try {
      await api(`/api/policy/${encodeURIComponent(policyVersion)}?profileId=${encodeURIComponent(state.profile.id)}`, { method: 'DELETE' });
      setPolicyVersion(null);
      await onChanged();
      onToast(t('modal.policyRemoved'));
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.policyRemoveError')); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sources-title" tabIndex={-1} ref={dialogRef} onKeyDown={handleDialogKeyDown}>
        <header className="modal-head">
          <div>
            <p className="step-label modal-eyebrow">{t('modal.eyebrow')}</p>
            <h2 id="sources-title">{t('modal.title')}</h2>
          </div>
          <button type="button" className="icon-button modal-close" aria-label={t('common.close')} onClick={onClose}>{t('common.close')}</button>
        </header>
        <div className="modal-tabs" role="tablist" aria-label={t('modal.tabsAria')}>
          {TAB_ORDER.map((value, index) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? 'is-active' : ''}
              ref={(node) => { tabRefs.current[index] = node; }}
              onClick={() => setTab(value)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tabLabel(value)}
            </button>
          ))}
        </div>

        {tab === 'sources' && (
          <div className="modal-body">
            <h3>{t('modal.knownSources')}</h3>
            <div className="source-cards">
              {state.sources.length === 0 && <p className="micro-copy">{t('modal.noSources')}</p>}
              {state.sources.map((source) => (
                <article key={source.id} className={`source-card ${source.lastError ? 'has-error' : ''}`}>
                  <div className="source-card-head">
                    <strong>{source.type}</strong>
                    <span className={`state-badge ${source.hidden ? 'is-pinned' : source.enabled ? 'is-ok' : 'is-off'}`}>
                      {source.hidden ? t('modal.source.pinned') : source.enabled ? t('modal.source.enabled') : t('modal.source.disconnected')}
                    </span>
                  </div>
                  <code>{source.locator}</code>
                  <p>{t('modal.source.parser', { version: source.parserVersion, records: source.coverage.records, range: source.coverage.first ? `${formatLocal(source.coverage.first, state.profile.timezone, locale)} → ${formatLocal(source.coverage.last ?? source.coverage.first, state.profile.timezone, locale)}` : t('modal.source.nothing') })}</p>
                  {source.lastError && <p className="error-inline">{t('modal.source.unreadable', { error: source.lastError })}</p>}
                  {source.coverage.warnings.length > 0 && <ul className="source-warnings">{source.coverage.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
                </article>
              ))}
            </div>

            <h3>{t('modal.discovery')}</h3>
            <div className="discovery-list">
              {candidates.map((candidate) => (
                <div key={`${candidate.type}:${candidate.locator}`} className="discovery-row">
                  <div><strong>{sourceTypeLabel(candidate.type)}</strong> · {candidate.available ? t('modal.available') : t('modal.notFound')}<br /><code>{candidate.locator}</code><p>{candidate.summary}</p></div>
                  <button type="button" className="text-button" onClick={() => { setType(candidate.type); setLocator(candidate.locator); setPreview(null); setConsent(false); }}>{t('modal.usePath')}</button>
                </div>
              ))}
            </div>

            <h3>{t('modal.importSource')}</h3>
            <form className="import-form" onSubmit={(event) => { event.preventDefault(); void runImport(); }}>
              <label>{t('modal.sourceType')}
                <select value={type} onChange={(event) => { setType(event.target.value); setPreview(null); }}>
                  {IMPORT_TYPES.map((item) => <option key={item.value} value={item.value}>{sourceTypeLabel(item.value)}</option>)}
                </select>
              </label>
              <label className="span-2">{t('modal.localPath')}
                <input required value={locator} placeholder={t('modal.localPathPlaceholder')} onChange={(event) => { setLocator(event.target.value); setPreview(null); }} />
              </label>
              <label className="inline-check"><input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.target.checked)} /> {t('modal.pinHidden')}</label>
              <div className="form-actions span-2">
                <button type="button" className="secondary-button" onClick={() => { void runPreview(); }}>{t('modal.previewAccess')}</button>
                <button type="submit" className="primary-button" disabled={busy}>{t('modal.importButton')}</button>
              </div>
              {preview && (
                <div className="preview-access span-2">
                  <strong>{preview.available ? t('modal.readable') : t('modal.unavailable')} — {preview.summary}</strong>
                  <p>{t('modal.wouldAccess')}</p>
                  <ul>{preview.wouldAccess.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
                </div>
              )}
              <label className="inline-check span-2 consent-line">
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                {t('modal.consent')}
              </label>
            </form>
          </div>
        )}

        {tab === 'providers' && (
          <ProvidersSettings
            state={state}
            onChanged={onChanged}
            onOpenManualImport={() => setTab('sources')}
            onError={onError}
            onToast={onToast}
          />
        )}

        {tab === 'policy' && (
          <div className="modal-body">
            <h3>{t('modal.policyTitle')}</h3>
            <p className="micro-copy">{t('modal.policyNote')}</p>
            <div className="policy-status">
              <span>{policyVersion ? t('modal.activePolicy', { version: policyVersion }) : t('modal.noPolicy')}</span>
              {policyVersion && <button type="button" className="text-button danger" disabled={busy} onClick={() => { void removePolicy(); }}>{t('modal.removePolicy')}</button>}
            </div>
            <label className="file-button">{t('modal.loadPolicyFile')}
              <input type="file" accept="application/json,.json" onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void file.text().then((text) => setPolicyText(text));
              }} />
            </label>
            <label>{t('modal.policyJson')}
              <textarea className="policy-editor" rows={18} spellCheck={false} value={policyText} onChange={(event) => setPolicyText(event.target.value)} />
            </label>
            <button type="button" className="primary-button" disabled={busy} onClick={() => { void importPolicy(); }}>{t('modal.validatePolicy')}</button>
          </div>
        )}

        {tab === 'jira' && (
          <div className="modal-body">
            <h3>{t('modal.jiraTitle')}</h3>
            <p className="micro-copy">{t('modal.jiraNote', { base: 'JIRA_BASE_URL', email: 'JIRA_EMAIL', token: 'JIRA_API_TOKEN' })}</p>
            <div className="policy-status">
              <span>
                {jiraStatus?.verified
                  ? t('modal.jiraVerified', { name: jiraStatus.account?.displayName ?? '', site: jiraStatus.account?.siteUrl ?? '' })
                  : jiraStatus?.environmentConfigured
                    ? t('modal.jiraEnvNotVerified')
                    : t('modal.jiraNotConfigured')}
              </span>
              <button type="button" className="secondary-button" disabled={jiraBusy || !jiraStatus?.environmentConfigured}
                onClick={() => { void jiraAction(t('modal.jiraVerifiedToast'), '/api/jira/verify', {}, (result) => (result.verified ? t('modal.jiraVerifiedToast') : t('modal.jiraIssuesToast'))); }}>
                {t('modal.verifyConnection')}
              </button>
            </div>
            {!jiraStatus?.environmentConfigured && (
              <div className="preview-access">
                <strong>{t('modal.mockTitle')}</strong>
                <p>{t('modal.mockNote', { command: 'npm run docker:jira:up', doc: 'docs/jira-integration.md' })}</p>
              </div>
            )}
            {jiraStatus && (
              <div className="jira-status-grid">
                <span><strong>{t('modal.site')}</strong> {jiraStatus.baseUrl ?? t('modal.notConfigured')}</span>
                <span><strong>{t('modal.account')}</strong> {jiraStatus.account ? `${jiraStatus.account.displayName} (${jiraStatus.account.accountId})` : t('modal.notVerified')}</span>
                <span><strong>{t('modal.timeTracking')}</strong> {jiraStatus.account ? (jiraStatus.account.timeTrackingEnabled ? t('modal.enabled') : t('modal.disabled')) : t('common.unknown')}</span>
                <span><strong>{t('modal.permissions')}</strong> {jiraStatus.account ? `${t('modal.browse', { value: jiraStatus.account.permissions.BROWSE_PROJECTS ? t('common.yes') : t('common.no') })} · ${t('modal.work', { value: jiraStatus.account.permissions.WORK_ON_ISSUES ? t('common.yes') : t('common.no') })}` : t('common.unknown')}</span>
                {jiraStatus.account?.timeZone && <span><strong>{t('modal.userTimezone')}</strong> {jiraStatus.account.timeZone}</span>}
              </div>
            )}
            {jiraStatus && (jiraStatus.issues.length > 0 || jiraStatus.warnings.length > 0) && (
              <div className="warning-stack">
                {jiraStatus.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
                {jiraStatus.warnings.map((warning) => <p key={warning}>{warning}</p>)}
              </div>
            )}
            <div className="form-actions">
              <button type="button" className="primary-button" disabled={jiraBusy || !jiraStatus?.verified}
                onClick={() => { void jiraAction(t('modal.prepareDraftsToast', { count: 0 }), '/api/jira/proposals', { selectionId: state.selection.id, locale }, (result) => t('modal.prepareDraftsToast', { count: (result.deliveries as unknown[] | undefined)?.length ?? 0 })); }}>
                {t('modal.prepareDrafts')}
              </button>
              <span className="micro-copy">{t('modal.prepareDraftsNote')}</span>
            </div>
            <h3>{t('modal.deliveryJournal')}</h3>
            {jiraDeliveries.length === 0 && <p className="micro-copy">{t('modal.noDeliveries')}</p>}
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
                      <span><strong>{t('modal.payloadDigest')}</strong> <code>{delivery.payloadDigest.slice(0, 16)}…</code></span>
                      <span><strong>{t('modal.remoteId')}</strong> {delivery.remoteId ?? t('common.none')}</span>
                      <span><strong>{t('modal.attempts')}</strong> {delivery.attempts}</span>
                      <span><strong>{t('modal.approval')}</strong> {delivery.approvalTime ? `${delivery.approvedBy ?? 'local'} · ${delivery.approvalTime}` : t('modal.notApproved')}</span>
                    </div>
                    {delivery.lastError && <p className="error-inline"><strong>{delivery.lastErrorCode}</strong> · {delivery.lastError}</p>}
                    <details className="evidence-chip">
                      <summary>{t('modal.exactPayload')}</summary>
                      <pre className="jira-payload">{JSON.stringify(delivery.payload, null, 2)}</pre>
                    </details>
                    {preflight && (
                      <div className={`jira-preflight ${preflight.eligible ? 'is-ok' : 'is-blocked'}`}>
                        <strong>{preflight.eligible ? t('modal.preflightPassed') : t('modal.preflightBlocked')}</strong>
                        {preflight.issue && <span> · {preflight.issue.key} {preflight.issue.summary} · {t('modal.remainingEstimate', { seconds: preflight.issue.remainingEstimateSeconds ?? t('common.unknown') })}</span>}
                        {preflight.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
                        {preflight.warnings.map((warning) => <p key={warning}>{warning}</p>)}
                        {preflight.remoteMatches.map((match) => <p key={match.id}>{t('modal.likelyRemoteMatch', { id: match.id, started: match.started, seconds: match.timeSpentSeconds })}</p>)}
                      </div>
                    )}
                    <div className="jira-actions">
                      <button type="button" className="text-button" disabled={jiraBusy}
                        onClick={async () => {
                          setJiraBusy(true);
                          try {
                            const result = await api<{ preflight: JiraPreflight }>('/api/jira/preflight', { method: 'POST', body: { profileId: state.profile.id, deliveryId: delivery.id } });
                            setJiraPreflights((current) => ({ ...current, [delivery.id]: result.preflight }));
                            await loadJira();
                          } catch (error) { onError(error instanceof Error ? error.message : t('modal.preflightError')); }
                          finally { setJiraBusy(false); }
                        }}>{t('modal.preflight')}</button>
                      {delivery.state === 'DRAFT' && (
                        <button type="button" className="primary-button compact" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.approvedToast'), '/api/jira/approve', { deliveryId: delivery.id }); }}>
                          {t('modal.approveDraft')}
                        </button>
                      )}
                      {delivery.state === 'APPROVED' && (
                        <button type="button" className="primary-button compact" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.submitApproved'), '/api/jira/submit', { deliveryId: delivery.id }, (result) => result.outcome === 'SUBMITTED' ? t('modal.submittedToast', { id: (result.delivery as JiraDelivery).remoteId ?? '' }) : t('modal.outcome', { outcome: String(result.outcome), message: result.error ? String((result.error as { message?: string }).message ?? '') : '' })); }}>
                          {t('modal.submitApproved')}
                        </button>
                      )}
                      {['UNKNOWN', 'SENDING', 'FAILED', 'APPROVED', 'DRAFT'].includes(delivery.state) && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.reconciledToast'), '/api/jira/reconcile', { deliveryId: delivery.id }, () => t('modal.reconciledToast')); }}>
                          {t('modal.reconcile')}
                        </button>
                      )}
                      {(delivery.state === 'APPROVED' || delivery.state === 'DRAFT') && (delivery.lastErrorCode === 'REMOTE_MATCH' || preflight?.remoteMatches.length) && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.linkedToast'), '/api/jira/reconcile', { deliveryId: delivery.id, linkExisting: true }, () => t('modal.linkedToast')); }}>
                          {t('modal.linkExisting')}
                        </button>
                      )}
                      {delivery.state === 'FAILED' && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.reopenedToast'), '/api/jira/reopen', { deliveryId: delivery.id }); }}>
                          {t('modal.reopen')}
                        </button>
                      )}
                      {delivery.state === 'SUBMITTED' && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.correctionToast'), '/api/jira/correction', { deliveryId: delivery.id, locale }, () => t('modal.correctionToast')); }}>
                          {t('modal.prepareCorrection')}
                        </button>
                      )}
                      {['DRAFT', 'APPROVED', 'FAILED'].includes(delivery.state) && (
                        <button type="button" className="text-button danger" disabled={jiraBusy}
                          onClick={() => { void jiraAction(t('modal.discardedToast'), '/api/jira/discard', { deliveryId: delivery.id }); }}>
                          {t('modal.discard')}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'data' && (
          <div className="modal-body">
            <h3>{t('modal.storageTitle')}</h3>
            {storage && (
              <div className="storage-panel">
                <div className="jira-status-grid">
                  <span><strong>{t('modal.totalOnDisk')}</strong> {formatBytes(storage.totalBytes)}</span>
                  <span><strong>{t('modal.database')}</strong> {formatBytes(storage.databaseBytes)}</span>
                  <span><strong>{t('modal.walShm')}</strong> {formatBytes(storage.walBytes)} / {formatBytes(storage.shmBytes)}</span>
                  <span><strong>{t('modal.journalSync')}</strong> {storage.journalMode} · {storage.synchronous === 1 ? 'NORMAL' : storage.synchronous}</span>
                  <span><strong>{t('modal.pages')}</strong> {storage.pageCount} × {storage.pageSize} B · {t('modal.freePages', { count: storage.freelistPages })}</span>
                  <span><strong>{t('modal.autoVacuum')}</strong> {storage.autoVacuum === 2 ? t('modal.autoVacuumIncremental') : storage.autoVacuum === 1 ? t('modal.autoVacuumFull') : t('modal.autoVacuumNone')}</span>
                </div>
                {storage.profiles.map((profile) => (
                  <p key={profile.profileId} className="micro-copy">
                    {t('modal.profileStorage', { id: profile.profileId, evidence: profile.evidence, activities: profile.activities, timeEntries: profile.timeEntries, allocations: profile.allocations, reports: profile.reports, selections: profile.selections, deliveries: profile.jiraDeliveries })}
                  </p>
                ))}
                <details className="evidence-chip">
                  <summary>{t('modal.tableSizes', { count: storage.tables.length })}</summary>
                  <div className="storage-tables">
                    {storage.tables.map((table) => <span key={table.table}><code>{table.table}</code> {t('modal.rows', { count: table.rows })}{table.bytes !== null ? ` · ${formatBytes(table.bytes)}` : ''}</span>)}
                  </div>
                </details>
                <ul className="storage-notes">{storage.notes.map((note) => <li key={note}>{note}</li>)}</ul>
                <div className="form-actions">
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => { void compact(false); }}>{t('modal.optimizeWal')}</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => { void compact(true); }}>{t('modal.vacuumSpace')}</button>
                </div>
                <p className="micro-copy">{t('modal.vacuumNote')}</p>
              </div>
            )}
            <section className="danger-zone">
              <h3>{t('modal.retentionTitle')}</h3>
              <p className="micro-copy">{t('modal.retentionNote')}</p>
              <div className="inline-form">
                <label>{t('modal.retentionLabel')}
                  <input value={before} onChange={(event) => setBefore(event.target.value)} />
                </label>
                <button type="button" className="secondary-button" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try {
                    const result = await api<{ deleted: number }>('/api/retention/delete-before', { method: 'POST', body: { profileId: state.profile.id, before } });
                    await onChanged(); onToast(t('modal.retentionToast', { count: result.deleted }));
                  } catch (error) { onError(error instanceof Error ? error.message : t('modal.retentionError')); }
                  finally { setBusy(false); }
                }}>{t('modal.applyRetention')}</button>
              </div>
            </section>
            <section className="danger-zone">
              <h3>{t('modal.rebuildTitle')}</h3>
              <p className="micro-copy">{t('modal.rebuildNote')}</p>
              <button type="button" className="secondary-button" disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  const result = await api<{ sources: number; imported: number }>('/api/profile/rebuild', { method: 'POST', body: { profileId: state.profile.id } });
                  await onChanged(); onToast(t('modal.rebuiltToast', { sources: result.sources, imported: result.imported }));
                } catch (error) { onError(error instanceof Error ? error.message : t('modal.rebuildError')); }
                finally { setBusy(false); }
              }}>{t('modal.rebuild')}</button>
            </section>
            <section className="danger-zone">
              <h3>{t('modal.purgeTitle')}</h3>
              <p className="micro-copy">{t('modal.purgeNote')}</p>
              <label className="inline-check"><input type="checkbox" checked={purgeConfirm} onChange={(event) => setPurgeConfirm(event.target.checked)} /> {t('modal.purgeConfirm')}</label>
              <button type="button" className="danger-button" disabled={!purgeConfirm || busy} onClick={async () => {
                setBusy(true);
                try {
                  await api('/api/profile/purge', { method: 'POST', body: { profileId: state.profile.id, confirm: true } });
                  onClose(); await onPurged(); onToast(t('modal.purgedToast'));
                } catch (error) { onError(error instanceof Error ? error.message : t('modal.purgeError')); }
                finally { setBusy(false); }
              }}>{t('modal.purge')}</button>
            </section>
            <div className="encryption-note">
              <strong>{t('modal.encryptionTitle')}</strong>
              <p>{t('modal.encryptionNote')}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
