import { useEffect, useRef, useState } from 'react';
import type { JiraConnectionStatus, JiraDelivery, JiraPreflight, PolicyDocument, ReviewState, SourceType } from '../contracts.js';
import type { StorageStats } from '../db/storage.js';
import { api } from './api.js';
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
  { value: 'git', label: 'Local Git repository (read-only log)' },
  { value: 'issue-catalog', label: 'Issue catalog CSV' },
];

const TEMPLATE_POLICY: PolicyDocument = {
  schemaVersion: '1.0', version: 'LOCAL-1', entity: 'Your entity', reportingBasis: 'Management review estimate',
  effectiveFrom: '2027-01-01', reviewer: 'Controller name', sourceReference: 'Dated register reference',
  projects: [{ name: 'Project name', entity: 'Your entity', costCenter: 'COST-CENTER', budgetCategory: 'Budget category', phase: 'Phase', hourlyCostRate: '0', currency: 'RON' }],
  rules: [{ project: 'Project name', phase: 'Phase', activityPattern: 'pattern', from: '2027-01-01', to: '2027-12-31', suggestion: 'OPEX_CANDIDATE', rationale: 'Why the dated register supports this review candidate' }],
};

const TAB_ORDER = ['sources', 'policy', 'jira', 'data'] as const;
type TabKey = (typeof TAB_ORDER)[number];

const TAB_LABELS: Record<TabKey, string> = {
  sources: 'Sources',
  policy: 'Policy register',
  jira: 'Jira delivery',
  data: 'Retention & recovery',
};

const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SourcesModal({ state, onClose, onChanged, onPurged, onError, onToast }: Props) {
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
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not load Jira status'); }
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
      onToast(`Database ${vacuum ? 'vacuumed' : 'optimized'}: ${formatBytes(result.before.totalBytes)} → ${formatBytes(result.after.totalBytes)}.`);
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : 'Storage maintenance failed'); }
    finally { setBusy(false); }
  };

  const jiraAction = async (label: string, path: string, body: Record<string, unknown>, success?: (result: Record<string, unknown>) => string): Promise<void> => {
    setJiraBusy(true);
    try {
      const result = await api<Record<string, unknown>>(path, { method: 'POST', body: { profileId: state.profile.id, ...body } });
      await loadJira();
      onToast(success ? success(result) : label);
      return;
    } catch (error) { onError(error instanceof Error ? error.message : 'Jira action failed'); }
    finally { setJiraBusy(false); }
  };

  const runPreview = async (): Promise<void> => {
    try {
      const result = await api<{ available: boolean; summary: string; wouldAccess: string[] }>('/api/preview-import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator },
      });
      setPreview(result);
    } catch (error) { onError(error instanceof Error ? error.message : 'Preview failed'); }
  };

  const runImport = async (): Promise<void> => {
    if (!consent) { onError('Confirm consent to read this local source before importing.'); return; }
    setBusy(true);
    try {
      const result = await api<{ imported?: number; duplicates?: number; quarantined?: number; warnings?: string[] }>('/api/import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator, consent: true, hidden },
      });
      await onChanged();
      onToast(`Imported ${result.imported ?? 0} new record(s), ${result.duplicates ?? 0} duplicate(s), ${result.quarantined ?? 0} quarantined.`);
      setPreview(null);
    } catch (error) { onError(error instanceof Error ? error.message : 'Import failed'); }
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
      onToast(`Policy ${result.policyVersion} imported. Allocations were recalculated; no treatment is auto-approved.`);
    } catch (error) { onError(error instanceof Error ? error.message : 'Policy import failed'); }
    finally { setBusy(false); }
  };

  const removePolicy = async (): Promise<void> => {
    if (!policyVersion) return;
    setBusy(true);
    try {
      await api(`/api/policy/${encodeURIComponent(policyVersion)}?profileId=${encodeURIComponent(state.profile.id)}`, { method: 'DELETE' });
      setPolicyVersion(null);
      await onChanged();
      onToast('Policy removed. All confirmed time is now unclassified; confirmed time did not change.');
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not remove policy'); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sources-title" tabIndex={-1} ref={dialogRef} onKeyDown={handleDialogKeyDown}>
        <header className="modal-head">
          <div>
            <p className="step-label modal-eyebrow">Workspace settings</p>
            <h2 id="sources-title">Sources &amp; policy</h2>
          </div>
          <button type="button" className="icon-button modal-close" aria-label="Close" onClick={onClose}>Close</button>
        </header>
        <div className="modal-tabs" role="tablist" aria-label="Sources and policy sections">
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
              {TAB_LABELS[value]}
            </button>
          ))}
        </div>

        {tab === 'sources' && (
          <div className="modal-body">
            <h3>Known sources in this profile</h3>
            <div className="source-cards">
              {state.sources.length === 0 && <p className="micro-copy">No sources yet. Add notes or import a CSV below.</p>}
              {state.sources.map((source) => (
                <article key={source.id} className={`source-card ${source.lastError ? 'has-error' : ''}`}>
                  <div className="source-card-head">
                    <strong>{source.type}</strong>
                    <span className={`state-badge ${source.hidden ? 'is-pinned' : source.enabled ? 'is-ok' : 'is-off'}`}>
                      {source.hidden ? 'Pinned exclusion' : source.enabled ? 'Enabled' : 'Disconnected'}
                    </span>
                  </div>
                  <code>{source.locator}</code>
                  <p>Parser {source.parserVersion} · {source.coverage.records} record(s) · covers {source.coverage.first ? `${formatLocal(source.coverage.first, state.profile.timezone)} → ${formatLocal(source.coverage.last ?? source.coverage.first, state.profile.timezone)}` : 'nothing yet'}</p>
                  {source.lastError && <p className="error-inline">Unreadable: {source.lastError}</p>}
                  {source.coverage.warnings.length > 0 && <ul className="source-warnings">{source.coverage.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
                </article>
              ))}
            </div>

            <h3>Discovery — availability only</h3>
            <div className="discovery-list">
              {candidates.map((candidate) => (
                <div key={`${candidate.type}:${candidate.locator}`} className="discovery-row">
                  <div><strong>{candidate.type}</strong> · {candidate.available ? 'Available on this machine' : 'Not found'}<br /><code>{candidate.locator}</code><p>{candidate.summary}</p></div>
                  <button type="button" className="text-button" onClick={() => { setType(candidate.type); setLocator(candidate.locator); setPreview(null); setConsent(false); }}>Use path</button>
                </div>
              ))}
            </div>

            <h3>Import a local source</h3>
            <form className="import-form" onSubmit={(event) => { event.preventDefault(); void runImport(); }}>
              <label>Source type
                <select value={type} onChange={(event) => { setType(event.target.value); setPreview(null); }}>
                  {IMPORT_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <label className="span-2">Local path (must be inside an approved canonical root)
                <input required value={locator} placeholder="/absolute/path/to/file-or-folder" onChange={(event) => { setLocator(event.target.value); setPreview(null); }} />
              </label>
              <label className="inline-check"><input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.target.checked)} /> Pin as hidden personal source</label>
              <div className="form-actions span-2">
                <button type="button" className="secondary-button" onClick={() => { void runPreview(); }}>Preview access</button>
                <button type="submit" className="primary-button" disabled={busy}>Import source</button>
              </div>
              {preview && (
                <div className="preview-access span-2">
                  <strong>{preview.available ? 'Readable' : 'Unavailable'} — {preview.summary}</strong>
                  <p>This reader would access:</p>
                  <ul>{preview.wouldAccess.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
                </div>
              )}
              <label className="inline-check span-2 consent-line">
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                I consent to Daydiff reading this local path. Source files stay read-only; only selected, redacted excerpts are indexed.
              </label>
            </form>
          </div>
        )}

        {tab === 'policy' && (
          <div className="modal-body">
            <h3>Versioned policy register</h3>
            <p className="micro-copy">No default policy ships. Without one, confirmed entries stay UNCLASSIFIED. Suggested and approved treatment remain separate fields; Release A never fills approved treatment.</p>
            <div className="policy-status">
              <span>{policyVersion ? `Active policy: ${policyVersion}` : 'No policy configured'}</span>
              {policyVersion && <button type="button" className="text-button danger" disabled={busy} onClick={() => { void removePolicy(); }}>Remove policy</button>}
            </div>
            <label className="file-button">Load policy JSON file
              <input type="file" accept="application/json,.json" onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void file.text().then((text) => setPolicyText(text));
              }} />
            </label>
            <label>Policy JSON
              <textarea className="policy-editor" rows={18} spellCheck={false} value={policyText} onChange={(event) => setPolicyText(event.target.value)} />
            </label>
            <button type="button" className="primary-button" disabled={busy} onClick={() => { void importPolicy(); }}>Validate & import policy</button>
          </div>
        )}

        {tab === 'jira' && (
          <div className="modal-body">
            <h3>Jira Cloud worklog delivery</h3>
            <p className="micro-copy">Release B integration. Credentials are read only from <code>JIRA_BASE_URL</code>, <code>JIRA_EMAIL</code> and <code>JIRA_API_TOKEN</code>; the token is never stored or displayed. Every draft shows its exact destination and payload, approval is a separate human click, and nothing is sent until you submit an approved entry. Timeouts become UNKNOWN and must be reconciled before any retry.</p>
            <div className="policy-status">
              <span>
                {jiraStatus?.verified
                  ? `Verified: ${jiraStatus.account?.displayName} · ${jiraStatus.account?.siteUrl}`
                  : jiraStatus?.environmentConfigured
                    ? 'Jira environment configured, connection not verified or has issues'
                    : 'Jira environment not configured'}
              </span>
              <button type="button" className="secondary-button" disabled={jiraBusy || !jiraStatus?.environmentConfigured}
                onClick={() => { void jiraAction('Jira connection verified.', '/api/jira/verify', {}, (result) => (result.verified ? 'Jira connection verified.' : 'Jira connection has blocking issues; review them below.')); }}>
                Verify connection
              </button>
            </div>
            {!jiraStatus?.environmentConfigured && (
              <div className="preview-access">
                <strong>Local mock option</strong>
                <p>Start the Docker mock with <code>npm run docker:jira:up</code>, then launch the server with the mock environment variables from <code>docs/jira-integration.md</code>. The mock is synthetic, not a real Jira connection.</p>
              </div>
            )}
            {jiraStatus && (
              <div className="jira-status-grid">
                <span><strong>Site</strong> {jiraStatus.baseUrl ?? 'not configured'}</span>
                <span><strong>Account</strong> {jiraStatus.account ? `${jiraStatus.account.displayName} (${jiraStatus.account.accountId})` : 'not verified'}</span>
                <span><strong>Time tracking</strong> {jiraStatus.account ? (jiraStatus.account.timeTrackingEnabled ? 'enabled' : 'disabled') : 'unknown'}</span>
                <span><strong>Permissions</strong> {jiraStatus.account ? `Browse ${jiraStatus.account.permissions.BROWSE_PROJECTS ? 'yes' : 'no'} · Work ${jiraStatus.account.permissions.WORK_ON_ISSUES ? 'yes' : 'no'}` : 'unknown'}</span>
                {jiraStatus.account?.timeZone && <span><strong>User timezone</strong> {jiraStatus.account.timeZone}</span>}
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
                onClick={() => { void jiraAction('Jira drafts prepared.', '/api/jira/proposals', { selectionId: state.selection.id, locale: state.profile.locale }, (result) => `${(result.deliveries as unknown[] | undefined)?.length ?? 0} Jira draft(s) prepared. Human approval is required.`); }}>
                Prepare drafts from current selection
              </button>
              <span className="micro-copy">Only confirmed time with reviewed start, resolved overlaps and accessible issues produces drafts.</span>
            </div>
            <h3>Local delivery journal</h3>
            {jiraDeliveries.length === 0 && <p className="micro-copy">No Jira delivery drafts yet.</p>}
            <div className="jira-delivery-list">
              {jiraDeliveries.map((delivery) => {
                const preflight = jiraPreflights[delivery.id];
                return (
                  <article key={delivery.id} className="jira-delivery-card">
                    <div className="source-card-head">
                      <strong>{delivery.issueKey} · {delivery.operation === 'UPDATE' ? 'Correction' : 'New worklog'} · {Math.round(delivery.durationSeconds / 60)} min</strong>
                      <span className={`state-badge jira-state-${delivery.state.toLowerCase()}`}>{delivery.state}</span>
                    </div>
                    <p>{delivery.description}</p>
                    <div className="jira-meta-grid">
                      <span><strong>Destination</strong> {delivery.destination}</span>
                      <span><strong>Account</strong> {delivery.accountId}</span>
                      <span><strong>Started</strong> {delivery.startedAt ?? 'missing — cannot send'}</span>
                      <span><strong>Work date</strong> {delivery.workDate}</span>
                      <span><strong>Payload digest</strong> <code>{delivery.payloadDigest.slice(0, 16)}…</code></span>
                      <span><strong>Remote ID</strong> {delivery.remoteId ?? 'none'}</span>
                      <span><strong>Attempts</strong> {delivery.attempts}</span>
                      <span><strong>Approval</strong> {delivery.approvalTime ? `${delivery.approvedBy ?? 'local'} at ${delivery.approvalTime}` : 'not approved'}</span>
                    </div>
                    {delivery.lastError && <p className="error-inline"><strong>{delivery.lastErrorCode}</strong> · {delivery.lastError}</p>}
                    <details className="evidence-chip">
                      <summary>Exact Jira payload (ADF comment, duration, start, adjustEstimate)</summary>
                      <pre className="jira-payload">{JSON.stringify(delivery.payload, null, 2)}</pre>
                    </details>
                    {preflight && (
                      <div className={`jira-preflight ${preflight.eligible ? 'is-ok' : 'is-blocked'}`}>
                        <strong>{preflight.eligible ? 'Preflight passed' : 'Preflight blocked'}</strong>
                        {preflight.issue && <span> · {preflight.issue.key} {preflight.issue.summary} · remaining estimate {preflight.issue.remainingEstimateSeconds ?? 'unknown'} s</span>}
                        {preflight.issues.map((issue) => <p key={`${issue.code}:${issue.message}`}><strong>{issue.code}</strong> · {issue.message}</p>)}
                        {preflight.warnings.map((warning) => <p key={warning}>{warning}</p>)}
                        {preflight.remoteMatches.map((match) => <p key={match.id}>Likely remote match: worklog {match.id} started {match.started} · {match.timeSpentSeconds} s</p>)}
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
                          } catch (error) { onError(error instanceof Error ? error.message : 'Preflight failed'); }
                          finally { setJiraBusy(false); }
                        }}>Preflight</button>
                      {delivery.state === 'DRAFT' && (
                        <button type="button" className="primary-button compact" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Draft approved by local user. Payload is locked; submit requires a separate action.', '/api/jira/approve', { deliveryId: delivery.id }); }}>
                          Approve draft
                        </button>
                      )}
                      {delivery.state === 'APPROVED' && (
                        <button type="button" className="primary-button compact" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Submission attempted.', '/api/jira/submit', { deliveryId: delivery.id }, (result) => result.outcome === 'SUBMITTED' ? `Submitted to Jira as worklog ${(result.delivery as JiraDelivery).remoteId}.` : `Submission outcome: ${String(result.outcome)}. ${result.error ? String((result.error as { message?: string }).message ?? '') : ''}`); }}>
                          Submit approved to Jira
                        </button>
                      )}
                      {['UNKNOWN', 'SENDING', 'FAILED', 'APPROVED', 'DRAFT'].includes(delivery.state) && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Reconciled with remote worklogs.', '/api/jira/reconcile', { deliveryId: delivery.id }, (result) => String(result.message ?? 'Reconciled.')); }}>
                          Reconcile (no POST)
                        </button>
                      )}
                      {(delivery.state === 'APPROVED' || delivery.state === 'DRAFT') && (delivery.lastErrorCode === 'REMOTE_MATCH' || preflight?.remoteMatches.length) && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Linked existing remote worklog; no new POST was made.', '/api/jira/reconcile', { deliveryId: delivery.id, linkExisting: true }, (result) => String(result.message ?? 'Linked.')); }}>
                          Link existing remote worklog
                        </button>
                      )}
                      {delivery.state === 'FAILED' && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Reopened as DRAFT; fresh approval required.', '/api/jira/reopen', { deliveryId: delivery.id }); }}>
                          Reopen as draft
                        </button>
                      )}
                      {delivery.state === 'SUBMITTED' && (
                        <button type="button" className="text-button" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Correction draft prepared.', '/api/jira/correction', { deliveryId: delivery.id, locale: state.profile.locale }, () => 'Correction draft prepared; human approval is required before any remote update.'); }}>
                          Prepare correction
                        </button>
                      )}
                      {['DRAFT', 'APPROVED', 'FAILED'].includes(delivery.state) && (
                        <button type="button" className="text-button danger" disabled={jiraBusy}
                          onClick={() => { void jiraAction('Delivery discarded; nothing was sent.', '/api/jira/discard', { deliveryId: delivery.id }); }}>
                          Discard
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
            <h3>SQLite storage</h3>
            {storage && (
              <div className="storage-panel">
                <div className="jira-status-grid">
                  <span><strong>Total on disk</strong> {formatBytes(storage.totalBytes)}</span>
                  <span><strong>Database</strong> {formatBytes(storage.databaseBytes)}</span>
                  <span><strong>WAL / SHM</strong> {formatBytes(storage.walBytes)} / {formatBytes(storage.shmBytes)}</span>
                  <span><strong>Journal / sync</strong> {storage.journalMode} · {storage.synchronous === 1 ? 'NORMAL' : storage.synchronous}</span>
                  <span><strong>Pages</strong> {storage.pageCount} × {storage.pageSize} B · free {storage.freelistPages}</span>
                  <span><strong>Auto-vacuum</strong> {storage.autoVacuum === 2 ? 'INCREMENTAL' : storage.autoVacuum === 1 ? 'FULL' : 'NONE (run vacuum)'}</span>
                </div>
                {storage.profiles.map((profile) => (
                  <p key={profile.profileId} className="micro-copy">
                    Profile {profile.profileId}: {profile.evidence} evidence · {profile.activities} activities · {profile.timeEntries} time entries · {profile.allocations} allocations · {profile.reports} reports · {profile.selections} selections · {profile.jiraDeliveries} Jira deliveries
                  </p>
                ))}
                <details className="evidence-chip">
                  <summary>Table sizes ({storage.tables.length} tables)</summary>
                  <div className="storage-tables">
                    {storage.tables.map((table) => <span key={table.table}><code>{table.table}</code> {table.rows} rows{table.bytes !== null ? ` · ${formatBytes(table.bytes)}` : ''}</span>)}
                  </div>
                </details>
                <ul className="storage-notes">{storage.notes.map((note) => <li key={note}>{note}</li>)}</ul>
                <div className="form-actions">
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => { void compact(false); }}>Optimize & checkpoint WAL</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => { void compact(true); }}>Vacuum & reclaim space</button>
                </div>
                <p className="micro-copy">Vacuum rewrites the local database file to reclaim free pages; it may take a moment on large databases. Source files and exports are untouched.</p>
              </div>
            )}
            <section className="danger-zone">
              <h3>Retention cutoff</h3>
              <p className="micro-copy">Deletes indexed evidence older than the cutoff, removes its excerpts and cached snippets, and marks dependent outputs stale. Original source files are never deleted.</p>
              <div className="inline-form">
                <label>Delete evidence before (UTC instant)
                  <input value={before} onChange={(event) => setBefore(event.target.value)} />
                </label>
                <button type="button" className="secondary-button" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try {
                    const result = await api<{ deleted: number }>('/api/retention/delete-before', { method: 'POST', body: { profileId: state.profile.id, before } });
                    await onChanged(); onToast(`Deleted ${result.deleted} indexed evidence item(s). Affected outputs are stale.`);
                  } catch (error) { onError(error instanceof Error ? error.message : 'Retention delete failed'); }
                  finally { setBusy(false); }
                }}>Apply retention cutoff</button>
              </div>
            </section>
            <section className="danger-zone">
              <h3>Rebuild index</h3>
              <p className="micro-copy">Rebuilds activities and evidence from enabled consented sources. Manual edits and manual activities are discarded; source files are untouched. Export anything you need first.</p>
              <button type="button" className="secondary-button" disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  const result = await api<{ sources: number; imported: number }>('/api/profile/rebuild', { method: 'POST', body: { profileId: state.profile.id } });
                  await onChanged(); onToast(`Rebuilt index from ${result.sources} source(s), ${result.imported} new record(s).`);
                } catch (error) { onError(error instanceof Error ? error.message : 'Rebuild failed'); }
                finally { setBusy(false); }
              }}>Rebuild index from sources</button>
            </section>
            <section className="danger-zone">
              <h3>Purge this profile</h3>
              <p className="micro-copy">Removes this profile's database records. Source files, exports and previously delivered records are not recalled or deleted. Release A has no remote writes.</p>
              <label className="inline-check"><input type="checkbox" checked={purgeConfirm} onChange={(event) => setPurgeConfirm(event.target.checked)} /> I understand purge is irreversible for this local profile</label>
              <button type="button" className="danger-button" disabled={!purgeConfirm || busy} onClick={async () => {
                setBusy(true);
                try {
                  await api('/api/profile/purge', { method: 'POST', body: { profileId: state.profile.id, confirm: true } });
                  onClose(); await onPurged(); onToast('Profile purged from this local database.');
                } catch (error) { onError(error instanceof Error ? error.message : 'Purge failed'); }
                finally { setBusy(false); }
              }}>Purge profile data</button>
            </section>
            <div className="encryption-note">
              <strong>Encryption boundary</strong>
              <p>The SQLite database is stored as a local file with owner-only permissions, not encrypted at rest. Use full-disk encryption and OS account protection for at-rest confidentiality.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
