import { useCallback, useEffect, useState } from 'react';
import type { Evidence, Locale, Profile, ReviewState } from '../contracts.js';
import { ActivityPanel } from './ActivityPanel.js';
import { api, hasToken } from './api.js';
import { Onboarding } from './Onboarding.js';
import { OutputPanel } from './OutputPanel.js';
import { SourcesModal } from './SourcesModal.js';
import { ThreadPanel } from './ThreadPanel.js';
import { addCalendarDays, formatDateLabel, formatDuration, formatLocal } from './time.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function App() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState('');
  const [state, setState] = useState<ReviewState | null>(null);
  const [date, setDate] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedParts, setSelectedParts] = useState<Record<string, string[]>>({});
  const [locale, setLocale] = useState<Locale>('en');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const applyState = useCallback((next: ReviewState): void => {
    setState(next);
    setSelectedIds(new Set(next.selection.evidenceIds));
    setSelectedParts(next.selection.evidenceParts ?? {});
    setLocale(next.profile.locale);
    const label = DATE_RE.test(next.window.label) ? next.window.label : next.window.start.slice(0, 10);
    setDate(label);
  }, []);

  const openProfile = useCallback(async (id: string, targetDate?: string): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const base = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(id)}`);
      const suggested = DATE_RE.test(base.window.label) ? base.window.label : base.window.start.slice(0, 10);
      const chosenDate = targetDate ?? suggested;
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(id)}&date=${encodeURIComponent(chosenDate)}`);
      setProfileId(id);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not load profile'); }
    finally { setLoading(false); }
  }, [applyState]);

  const loadProfiles = useCallback(async (preferred?: string, targetDate?: string): Promise<void> => {
    setLoading(true);
    try {
      const result = await api<{ profiles: Profile[] }>('/api/profiles');
      setProfiles(result.profiles);
      if (result.profiles.length === 0) { setState(null); setProfileId(''); return; }
      const params = new URLSearchParams(window.location.search);
      const wanted = preferred ?? params.get('profile') ?? result.profiles[0]?.id ?? '';
      const selected = result.profiles.find((profile) => profile.id === wanted) ?? result.profiles[0];
      if (selected) await openProfile(selected.id, targetDate);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not load profiles'); }
    finally { setLoading(false); }
  }, [openProfile]);

  useEffect(() => {
    if (!hasToken()) { setLoading(false); return; }
    void loadProfiles();
  }, [loadProfiles]);

  const applySelection = async (ids: string[], parts: Record<string, string[]>): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      const selected = await api<{ selectionId: string }>('/api/selection', {
        method: 'POST', body: {
          profileId: state.profile.id, evidenceIds: ids, evidenceParts: parts,
          start: state.window.start, end: state.window.end,
        },
      });
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&selectionId=${encodeURIComponent(selected.selectionId)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not update selection'); }
    finally { setBusy(false); }
  };

  const toggleThread = (evidenceId: string, checked: boolean): void => {
    const next = new Set(selectedIds);
    if (checked) next.add(evidenceId); else next.delete(evidenceId);
    void applySelection([...next], selectedParts);
  };

  const togglePart = (evidence: Evidence, partId: string, checked: boolean): void => {
    const allParts = (evidence.metadata.parts ?? []).map((part) => part.id);
    const current = selectedParts[evidence.id] ?? allParts;
    const nextParts = checked ? [...new Set([...current, partId])] : current.filter((id) => id !== partId);
    const nextIds = new Set(selectedIds);
    if (checked) nextIds.add(evidence.id);
    void applySelection([...nextIds], { ...selectedParts, [evidence.id]: nextParts });
  };

  const deleteEvidence = async (evidenceId: string): Promise<void> => {
    if (!state) return;
    if (!window.confirm('Delete this indexed evidence? Dependent outputs will be marked stale. Original source files are not changed.')) return;
    setBusy(true);
    try {
      await api(`/api/evidence/${encodeURIComponent(evidenceId)}?profileId=${encodeURIComponent(state.profile.id)}`, { method: 'DELETE' });
      const remaining = [...selectedIds].filter((id) => id !== evidenceId);
      await applySelection(remaining, selectedParts);
      setToast('Evidence deleted from the local index. Dependent outputs are stale.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not delete evidence'); }
    finally { setBusy(false); }
  };

  const reloadCurrent = async (extraEvidenceIds: string[] = []): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      const ids = [...new Set([...selectedIds, ...extraEvidenceIds])];
      if (ids.length === 0) {
        const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(date)}`);
        applyState(next);
        return;
      }
      const selected = await api<{ selectionId: string }>('/api/selection', {
        method: 'POST', body: {
          profileId: state.profile.id, evidenceIds: ids, evidenceParts: selectedParts,
          start: state.window.start, end: state.window.end,
        },
      });
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&selectionId=${encodeURIComponent(selected.selectionId)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not refresh review'); }
    finally { setBusy(false); }
  };

  const changeDate = async (nextDate: string): Promise<void> => {
    if (!state || !DATE_RE.test(nextDate)) return;
    setDate(nextDate);
    setBusy(true);
    try {
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(nextDate)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not change date'); }
    finally { setBusy(false); }
  };

  const undo = async (): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      const result = await api<{ undone: boolean; message: string }>('/api/undo', { method: 'POST', body: { profileId: state.profile.id } });
      await reloadCurrent();
      setToast(result.message);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not undo'); }
    finally { setBusy(false); }
  };

  if (!hasToken()) {
    return (
      <main className="locked-screen">
        <div className="locked-card">
          <p className="wordmark">Daydiff</p>
          <h1>Open Daydiff from its launch link.</h1>
          <p>This review screen is protected by a per-session token and accepts loopback connections only. Run <code>npm run demo</code> or <code>daydiff review --profile work</code>, then use the printed URL.</p>
        </div>
      </main>
    );
  }

  if (loading && !state && profiles.length === 0) {
    return <main className="loading-screen"><p className="wordmark">Daydiff</p><p>Reading the local review ledger…</p></main>;
  }

  if (profiles.length === 0) {
    return (
      <>
        {error && <div className="error-banner" role="alert">{error}<button type="button" onClick={() => setError('')}>Dismiss</button></div>}
        <Onboarding onReady={async (id, targetDate) => { await loadProfiles(id, targetDate); }} onError={setError} />
      </>
    );
  }

  if (!state) {
    return (
      <main className="loading-screen">
        {error && <div className="error-banner" role="alert">{error}</div>}
        <p className="wordmark">Daydiff</p><p>Preparing the review ledger…</p>
      </main>
    );
  }

  const readable = state.sources.filter((source) => !source.lastError && source.enabled).length;
  const pinned = state.sources.filter((source) => source.hidden).length;
  const unreadable = state.sources.filter((source) => Boolean(source.lastError)).length;
  const covered = state.sources.filter((source) => source.coverage.first).map((source) => source.coverage);
  const firstCoverage = covered.map((coverage) => coverage.first ?? '').filter(Boolean).sort()[0];
  const lastCoverage = covered.map((coverage) => coverage.last ?? '').filter(Boolean).sort().at(-1);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <p className="wordmark">Daydiff</p>
          <span className="tagline">Review ledger</span>
        </div>
        <div className="date-bar" role="group" aria-label="Work date">
          <button type="button" className="icon-button" aria-label="Previous day" disabled={busy} onClick={() => { void changeDate(addCalendarDays(date, -1)); }}>←</button>
          <label className="date-field">
            <span className="visually-hidden">Work date</span>
            <input type="date" value={date} onChange={(event) => { void changeDate(event.target.value); }} />
          </label>
          <button type="button" className="icon-button" aria-label="Next day" disabled={busy} onClick={() => { void changeDate(addCalendarDays(date, 1)); }}>→</button>
          <div className="date-caption">
            <strong>{formatDateLabel(date)}</strong>
            <span>{state.profile.timezone} · {formatDuration(state.summary.confirmedSeconds)} confirmed</span>
          </div>
        </div>
        <div className="topbar-controls">
          <label className="profile-switch">
            <span className="visually-hidden">Profile</span>
            <select aria-label="Profile" value={profileId} onChange={(event) => { void openProfile(event.target.value); }}>
              {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} ({profile.kind})</option>)}
            </select>
          </label>
          <div className="language-toggle" role="group" aria-label="Output language">
            {(['en', 'ro'] as Locale[]).map((value) => (
              <button key={value} type="button" aria-pressed={locale === value} className={locale === value ? 'is-active' : ''} onClick={() => setLocale(value)}>
                {value === 'en' ? 'EN' : 'RO'}
              </button>
            ))}
          </div>
          <button type="button" className="secondary-button compact" disabled={busy} onClick={() => { void undo(); }}>Undo</button>
          <button type="button" className="secondary-button compact" onClick={() => setModalOpen(true)}>Sources & policy</button>
        </div>
      </header>

      <div className="source-status" aria-label="Source status">
        <span className={`status-pill ${unreadable > 0 ? 'is-warn' : 'is-ok'}`}>{readable} readable</span>
        <span className="status-pill">{state.sources.length} sources</span>
        {pinned > 0 && <span className="status-pill is-pinned">{pinned} pinned exclusion</span>}
        {unreadable > 0 && <span className="status-pill is-error">{unreadable} unreadable</span>}
        <span className="coverage-text">
          Coverage: {firstCoverage && lastCoverage ? `${formatLocal(firstCoverage, state.profile.timezone)} → ${formatLocal(lastCoverage, state.profile.timezone)}` : 'no readable evidence yet'}
        </span>
        <span className="coverage-text">Profile: {state.profile.kind} · {state.profile.locale.toUpperCase()} · {state.profile.clientBoundary ? `client boundary ${state.profile.clientBoundary}` : 'no client boundary'}</span>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}

      <main className={`review-grid ${busy ? 'is-busy' : ''}`} aria-busy={busy}>
        <ThreadPanel state={state} selectedIds={selectedIds} selectedParts={selectedParts} busy={busy}
          onToggle={toggleThread} onTogglePart={togglePart} onDelete={(id) => { void deleteEvidence(id); }} />
        <ActivityPanel state={state} selectedIds={selectedIds} date={date} busy={busy}
          onChanged={reloadCurrent} onError={setError} onToast={setToast} />
        <OutputPanel state={state} locale={locale} selectionId={state.selection.id} busy={busy}
          onChanged={reloadCurrent} onError={setError} onToast={setToast} />
      </main>

      {modalOpen && (
        <SourcesModal state={state} onClose={() => setModalOpen(false)} onChanged={reloadCurrent}
          onPurged={async () => { await loadProfiles(); }} onError={setError} onToast={setToast} />
      )}
      <footer className="app-footer">
        <span>Loopback only · session-token protected · no external requests</span>
        <span>Drafts stay local. Jira drafts are never submitted.</span>
      </footer>
    </div>
  );
}
