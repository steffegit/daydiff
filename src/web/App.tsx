import { useCallback, useEffect, useState } from 'react';
import type {
  Evidence, GlobalSettings, GlobalSettingsPatch, Locale, Profile, ReviewState, ThemePreference,
} from '../contracts.js';
import { ActivityPanel } from './ActivityPanel.js';
import { api, hasToken } from './api.js';
import {
  ChevronLeftIcon, ChevronRightIcon, GearIcon, LogoMark, MoonIcon, OutputIcon, ReviewIcon, SunIcon, UndoIcon,
} from './Icons.js';
import { I18nProvider, LOCALES, useI18n } from './i18n.js';
import { Onboarding } from './Onboarding.js';
import { OutputPanel } from './OutputPanel.js';
import { SettingsDialog } from './settings/SettingsDialog.js';
import { ThreadPanel } from './ThreadPanel.js';
import { WorkContextBar } from './work/WorkContextBar.js';
import { addCalendarDays, formatDateLabel, formatDuration, formatLocal } from './time.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCALE_KEY = 'daydiff.locale';
const THEME_KEY = 'daydiff.theme';
type View = 'review' | 'output';
type Theme = ThemePreference;

const FALLBACK_SETTINGS: GlobalSettings = {
  schemaVersion: '1.0.0', locale: 'en', theme: 'dark', timezone: null,
  retention: { cutoff: null }, providerDefaults: {}, clientDefaults: {}, updatedAt: '',
};

function resolvedTheme(theme: Theme): 'dark' | 'light' {
  if (theme !== 'system') return theme;
  try { return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch { return 'dark'; }
}

function storedLocale(): Locale {
  try { return window.localStorage.getItem(LOCALE_KEY) === 'ro' ? 'ro' : 'en'; } catch { return 'en'; }
}

export function App() {
  const [locale, setLocaleState] = useState<Locale>(storedLocale);
  const setLocale = useCallback((next: Locale): void => {
    setLocaleState(next);
    try { window.localStorage.setItem(LOCALE_KEY, next); } catch { /* storage may be unavailable */ }
  }, []);
  return (
    <I18nProvider locale={locale} setLocale={setLocale}>
      <AppWorkspace />
    </I18nProvider>
  );
}

function AppWorkspace() {
  const { t, locale, setLocale } = useI18n();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState('');
  const [state, setState] = useState<ReviewState | null>(null);
  const [date, setDate] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedParts, setSelectedParts] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [view, setView] = useState<View>('review');
  const [settings, setSettings] = useState<GlobalSettings>(FALLBACK_SETTINGS);
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const stored = window.localStorage.getItem(THEME_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    } catch { /* storage may be unavailable */ }
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  });

  const updateGlobalSettings = useCallback(async (patch: GlobalSettingsPatch): Promise<GlobalSettings> => {
    const next = await api<GlobalSettings>('/api/settings', { method: 'PATCH', body: patch });
    setSettings(next);
    return next;
  }, []);

  useEffect(() => {
    const resolved = resolvedTheme(theme);
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = theme;
    try { window.localStorage.setItem(THEME_KEY, theme); } catch { /* storage may be unavailable */ }
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const listener = (): void => { document.documentElement.dataset.theme = media.matches ? 'light' : 'dark'; };
    media.addEventListener?.('change', listener);
    return () => media.removeEventListener?.('change', listener);
  }, [theme]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === ',' && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setModalOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    if (!hasToken()) return;
    void api<GlobalSettings>('/api/settings').then((loaded) => {
      setSettings(loaded);
      let storedLocale: string | null = null;
      let storedTheme: string | null = null;
      try {
        storedLocale = window.localStorage.getItem(LOCALE_KEY);
        storedTheme = window.localStorage.getItem(THEME_KEY);
      } catch { /* storage may be unavailable */ }
      if (!storedLocale && loaded.locale !== 'en') setLocale(loaded.locale);
      if (!storedTheme && loaded.theme !== 'dark') setTheme(loaded.theme);
    }).catch(() => undefined);
  }, [setLocale]);

  const applyState = useCallback((next: ReviewState): void => {
    setState(next);
    setSelectedIds(new Set(next.selection.evidenceIds));
    setSelectedParts(next.selection.evidenceParts ?? {});
    const label = DATE_RE.test(next.window.label) ? next.window.label : next.window.start.slice(0, 10);
    setDate(label);
  }, []);

  useEffect(() => {
    if (!state) return;
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(LOCALE_KEY); } catch { /* ignore */ }
    if (!stored && state.profile.locale !== locale) setLocale(state.profile.locale);
  }, [state, locale, setLocale]);

  const changeLocale = (next: Locale): void => {
    setLocale(next);
    void updateGlobalSettings({ locale: next }).catch(() => undefined);
    if (!state) return;
    void api(`/api/profile/${state.profile.id}`, { method: 'PATCH', body: { locale: next } }).catch(() => undefined);
  };

  const changeTheme = (next: Theme): void => {
    setTheme(next);
    void updateGlobalSettings({ theme: next }).catch(() => undefined);
  };

  const kindLabel = (kind: Profile['kind']): string => t(kind === 'work' ? 'onboarding.kind.work' : kind === 'client' ? 'onboarding.kind.client' : 'onboarding.kind.personal');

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
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.profileLoad')); }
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
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.profilesLoad')); }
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
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.selection')); }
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
    if (!window.confirm(t('confirm.deleteEvidence'))) return;
    setBusy(true);
    try {
      await api(`/api/evidence/${encodeURIComponent(evidenceId)}?profileId=${encodeURIComponent(state.profile.id)}`, { method: 'DELETE' });
      const remaining = [...selectedIds].filter((id) => id !== evidenceId);
      await applySelection(remaining, selectedParts);
      setToast(t('toast.evidenceDeleted'));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.deleteEvidence')); }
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
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.refresh')); }
    finally { setBusy(false); }
  };

  const changeTimezone = async (nextTimezone: string): Promise<void> => {
    if (!state) return;
    await api(`/api/profile/${encodeURIComponent(state.profile.id)}`, { method: 'PATCH', body: { timezone: nextTimezone } });
    await updateGlobalSettings({ timezone: nextTimezone });
    await reloadCurrent();
  };

  const changeWorkFilter = async (changes: { clientId: string | null; projectId: string | null }): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      await api(`/api/profile/${encodeURIComponent(state.profile.id)}`, {
        method: 'PATCH', body: { activeClientId: changes.clientId, activeProjectId: changes.projectId },
      });
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(date)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('work.error')); }
    finally { setBusy(false); }
  };

  const reloadWork = async (): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(date)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('work.error')); }
    finally { setBusy(false); }
  };

  const changeDate = async (nextDate: string): Promise<void> => {
    if (!state || !DATE_RE.test(nextDate)) return;
    setDate(nextDate);
    setBusy(true);
    try {
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(nextDate)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.changeDate')); }
    finally { setBusy(false); }
  };

  const undo = async (): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      const result = await api<{ undone: boolean; message: string }>('/api/undo', { method: 'POST', body: { profileId: state.profile.id } });
      await reloadCurrent();
      setToast(result.undone ? t('toast.undone') : t('toast.nothingToUndo'));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.undo')); }
    finally { setBusy(false); }
  };

  if (!hasToken()) {
    return (
      <main className="locked-screen">
        <div className="locked-card">
          <div className="brand-block"><LogoMark className="brand-mark" /><p className="wordmark">Daydiff</p></div>
          <p className="step-label">{t('locked.eyebrow')}</p>
          <h1>{t('locked.title')}</h1>
          <p>{t('locked.body', { demo: 'npm run demo', review: 'daydiff review --profile work' })}</p>
        </div>
      </main>
    );
  }

  if (loading && !state && profiles.length === 0) {
    return (
      <main className="loading-screen">
        <div className="brand-block"><LogoMark className="brand-mark" /><p className="wordmark">Daydiff</p></div>
        <p>{t('loading.reading')}</p>
      </main>
    );
  }

  if (profiles.length === 0) {
    return (
      <>
        {error && <div className="error-banner error-banner-global" role="alert"><span>{error}</span><button type="button" onClick={() => setError('')}>{t('common.dismiss')}</button></div>}
        <Onboarding onReady={async (id, targetDate) => { await loadProfiles(id, targetDate); }} onError={setError} />
      </>
    );
  }

  if (!state) {
    return (
      <main className="loading-screen">
        {error && <div className="error-banner" role="alert">{error}</div>}
        <div className="brand-block"><LogoMark className="brand-mark" /><p className="wordmark">Daydiff</p></div>
        <p>{t('loading.preparing')}</p>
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
      <aside className="sidebar">
        <div className="brand-block">
          <LogoMark className="brand-mark" />
          <div>
            <p className="wordmark">Daydiff</p>
            <span className="brand-caption">{t('brand.caption')}</span>
          </div>
        </div>

        <label className="profile-switch sidebar-profile">
          <span>{t('nav.profile')}</span>
          <select aria-label={t('nav.profile')} value={profileId} onChange={(event) => { void openProfile(event.target.value); }}>
            {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} ({kindLabel(profile.kind)})</option>)}
          </select>
        </label>

        <nav className="side-nav" aria-label={t('nav.primary')}>
          <p className="nav-label">{t('nav.workspace')}</p>
          <button type="button" className={`nav-item ${view === 'review' ? 'is-active' : ''}`} aria-current={view === 'review' ? 'page' : undefined} onClick={() => setView('review')}>
            <ReviewIcon />
            <span>{t('nav.review')}</span>
            <span className="nav-count">{selectedIds.size}</span>
          </button>
          <button type="button" className={`nav-item ${view === 'output' ? 'is-active' : ''}`} aria-current={view === 'output' ? 'page' : undefined} onClick={() => setView('output')}>
            <OutputIcon />
            <span>{t('nav.output')}</span>
            <span className="nav-count">{locale.toUpperCase()}</span>
          </button>

          <p className="nav-label nav-label-spaced">{t('nav.manage')}</p>
          <button type="button" className="nav-item" onClick={() => setModalOpen(true)}>
            <GearIcon />
            <span>{t('settings.title')}</span>
            <span className={`nav-status-dot ${unreadable > 0 ? 'is-warn' : 'is-ok'}`} aria-hidden="true" />
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="local-note">
            <span className="local-dot" aria-hidden="true" />
            <div>
              <strong>{t('nav.localWorkspace')}</strong>
              <span>{t('nav.localNote')}</span>
            </div>
          </div>
          <button
            type="button"
            className="theme-toggle"
            onClick={() => changeTheme(resolvedTheme(theme) === 'dark' ? 'light' : 'dark')}
            aria-label={t('nav.switchTheme', { mode: t(resolvedTheme(theme) === 'dark' ? 'nav.lightMode' : 'nav.darkMode') })}
          >
            {resolvedTheme(theme) === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span>{resolvedTheme(theme) === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}</span>
          </button>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-heading">
            <span className="topbar-eyebrow">{view === 'review' ? t('top.dailyWorkspace') : t('top.delivery')}</span>
            <h1>{view === 'review' ? t('top.review') : t('top.output')}</h1>
          </div>

          <div className="date-bar" role="group" aria-label={t('top.workDate')}>
            <button type="button" className="icon-button" aria-label={t('top.previousDay')} disabled={busy} onClick={() => { void changeDate(addCalendarDays(date, -1)); }}><ChevronLeftIcon /></button>
            <label className="date-field">
              <span className="visually-hidden">{t('top.workDate')}</span>
              <input type="date" value={date} onChange={(event) => { void changeDate(event.target.value); }} />
            </label>
            <button type="button" className="icon-button" aria-label={t('top.nextDay')} disabled={busy} onClick={() => { void changeDate(addCalendarDays(date, 1)); }}><ChevronRightIcon /></button>
            <div className="date-caption">
              <strong>{formatDateLabel(date, locale)}</strong>
              <span>{state.profile.timezone} · {t('top.confirmed', { duration: formatDuration(state.summary.confirmedSeconds, locale) })}</span>
            </div>
          </div>

          <div className="topbar-controls">
            <label className="language-select">
              <span className="visually-hidden">{t('top.language')}</span>
              <select aria-label={t('top.language')} value={locale} onChange={(event) => changeLocale(event.target.value as Locale)}>
                {LOCALES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <button type="button" className="secondary-button compact" disabled={busy} onClick={() => { void undo(); }}>
              <UndoIcon />
              <span>{t('top.undo')}</span>
            </button>
          </div>
        </header>

        <WorkContextBar state={state} busy={busy} onFilterChange={changeWorkFilter}
          onChanged={reloadWork} onError={setError} onToast={setToast} />

        <div className="source-status" role="status" aria-label={t('source.status')}>
          <span className="status-summary">
            <span className={`local-dot ${unreadable > 0 ? 'is-warn' : ''}`} aria-hidden="true" />
            {t('source.ready', { readable, total: state.sources.length })}
          </span>
          {pinned > 0 && <span className="status-note">{t(pinned === 1 ? 'source.pinnedOne' : 'source.pinnedMany', { count: pinned })}</span>}
          {unreadable > 0 && <span className="status-note is-error">{t('source.unreadable', { count: unreadable })}</span>}
          <span className="coverage-text">{t('source.coverage', { range: firstCoverage && lastCoverage ? `${formatLocal(firstCoverage, state.profile.timezone, locale)} → ${formatLocal(lastCoverage, state.profile.timezone, locale)}` : t('source.pending') })}</span>
          <span className="coverage-text status-profile">{kindLabel(state.profile.kind)} · {state.profile.clientBoundary ? t('source.client', { name: state.profile.clientBoundary }) : t('source.noClientBoundary')}</span>
        </div>

        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')}>{t('common.dismiss')}</button>
          </div>
        )}
        {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}

        <main className={`workspace ${busy ? 'is-busy' : ''}`} aria-busy={busy}>
          <div className="view-pane review-view" hidden={view !== 'review'}>
            <div className="review-grid">
              <ThreadPanel state={state} selectedIds={selectedIds} selectedParts={selectedParts} busy={busy}
                onToggle={toggleThread} onTogglePart={togglePart} onDelete={(id) => { void deleteEvidence(id); }} />
              <ActivityPanel state={state} selectedIds={selectedIds} date={date} busy={busy}
                onChanged={reloadCurrent} onError={setError} onToast={setToast} />
            </div>
          </div>
          <div className="view-pane output-view" hidden={view !== 'output'}>
            <OutputPanel state={state} locale={locale} selectionId={state.selection.id} busy={busy}
              onChanged={reloadCurrent} onError={setError} onToast={setToast} />
          </div>
        </main>
      </div>

      {modalOpen && (
        <SettingsDialog
          state={state}
          settings={settings}
          theme={theme}
          onClose={() => setModalOpen(false)}
          onSettingsChange={updateGlobalSettings}
          onLocaleChange={changeLocale}
          onThemeChange={changeTheme}
          onTimezoneChange={changeTimezone}
          onChanged={reloadCurrent}
          onPurged={async () => { await loadProfiles(); }}
          onError={setError}
          onToast={setToast}
        />
      )}
    </div>
  );
}
