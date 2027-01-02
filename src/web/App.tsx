import { CalendarDays, Check, ChevronLeft, ChevronRight, Loader2, Moon, PanelLeft, PanelRight, Settings, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DaySummary, DaySummaryResponse, Evidence, GlobalSettings, GlobalSettingsPatch, Locale, Profile, ReviewState, ThemePreference,
} from '../contracts.js';
import { ActivityPanel } from './ActivityPanel.js';
import { api, hasToken } from './api.js';
import { Button } from './components/ui/button.js';
import { TooltipProvider } from './components/ui/tooltip.js';
import { cn } from './components/ui/utils.js';
import { I18nProvider, useI18n } from './i18n.js';
import { LogoMark } from './Icons.js';
import { Onboarding } from './Onboarding.js';
import { OutputPanel } from './OutputPanel.js';
import { SettingsPage } from './settings/SettingsPage.js';
import { CommandPalette, type PaletteAction } from './shell/CommandPalette.js';
import { DayHeader } from './shell/DayHeader.js';
import { DayTimeline } from './shell/DayTimeline.js';
import { evidenceActivityMap, projectColorMap } from './shell/projectColors.js';
import { Sidebar, type DaysView } from './shell/Sidebar.js';
import { useMediaQuery } from './shell/useMediaQuery.js';
import { pinnedEvidenceIds, ThreadPanel } from './ThreadPanel.js';
import { addCalendarDays, todayInTimezone } from './time.js';
import { WorkContextBar } from './work/WorkContextBar.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCALE_KEY = 'daydiff.locale';
const THEME_KEY = 'daydiff.theme';
const DAYS_VIEW_KEY = 'daydiff.daysView';
const WIDE_QUERY = '(min-width: 1280px)';
const SIDEBAR_QUERY = '(min-width: 1024px)';

const FALLBACK_SETTINGS: GlobalSettings = {
  schemaVersion: '1.0.0', locale: 'en', theme: 'dark', timezone: null,
  retention: { cutoff: null }, providerDefaults: {}, clientDefaults: {}, updatedAt: '',
};

function resolvedTheme(theme: ThemePreference): 'dark' | 'light' {
  if (theme !== 'system') return theme;
  try { return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch { return 'dark'; }
}

function storedLocale(): Locale {
  try { return window.localStorage.getItem(LOCALE_KEY) === 'ro' ? 'ro' : 'en'; } catch { return 'en'; }
}

function storedDaysView(): DaysView {
  try { return window.localStorage.getItem(DAYS_VIEW_KEY) === 'month' ? 'month' : 'list'; } catch { return 'list'; }
}

function monthRange(year: number, monthIndex: number): [string, string] {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return [`${year}-${pad(monthIndex + 1)}-01`, `${year}-${pad(monthIndex + 1)}-${pad(last)}`];
}

export function App() {
  const [locale, setLocaleState] = useState<Locale>(storedLocale);
  const setLocale = useCallback((next: Locale): void => {
    setLocaleState(next);
    try { window.localStorage.setItem(LOCALE_KEY, next); } catch { /* storage may be unavailable */ }
  }, []);
  return (
    <TooltipProvider delayDuration={350}>
      <I18nProvider locale={locale} setLocale={setLocale}>
        <AppWorkspace />
      </I18nProvider>
    </TooltipProvider>
  );
}

function BrandScreen({ children }: { children: React.ReactNode }) {
  return (
    <main className="loading-screen flex h-dvh flex-col bg-background text-foreground">
      <div className="app-drag h-[52px] shrink-0" />
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-[52px]">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-6 text-foreground" />
          <p className="wordmark text-[15px] font-semibold">Daydiff</p>
        </div>
        {children}
      </div>
    </main>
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
  const [page, setPage] = useState<'day' | 'settings'>('day');
  const [settingsSection, setSettingsSection] = useState<string | undefined>(undefined);
  const [settings, setSettings] = useState<GlobalSettings>(FALLBACK_SETTINGS);
  const [days, setDays] = useState<Map<string, DaySummary>>(new Map());
  const [today, setToday] = useState<string | null>(null);
  const [daysView, setDaysViewState] = useState<DaysView>(storedDaysView);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const wide = useMediaQuery(WIDE_QUERY);
  const sidebarFits = useMediaQuery(SIDEBAR_QUERY);
  const [outputOpen, setOutputOpen] = useState(() => { try { return window.matchMedia(WIDE_QUERY).matches; } catch { return false; } });
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const loadedMonths = useRef(new Set<string>());
  const settingsTriggerRef = useRef<HTMLElement | null>(null);
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    try {
      const stored = window.localStorage.getItem(THEME_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    } catch { /* storage may be unavailable */ }
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  });

  // The output panel docks beside the day on wide windows and floats over it otherwise.
  useEffect(() => { setOutputOpen(wide); }, [wide]);
  useEffect(() => { if (sidebarFits) setDrawerOpen(false); }, [sidebarFits]);

  const setDaysView = (next: DaysView): void => {
    setDaysViewState(next);
    try { window.localStorage.setItem(DAYS_VIEW_KEY, next); } catch { /* storage may be unavailable */ }
  };

  const updateGlobalSettings = useCallback(async (patch: GlobalSettingsPatch): Promise<GlobalSettings> => {
    const next = await api<GlobalSettings>('/api/settings', { method: 'PATCH', body: patch });
    setSettings(next);
    return next;
  }, []);

  const changeTheme = useCallback((next: ThemePreference): void => {
    setThemeState(next);
    void updateGlobalSettings({ theme: next }).catch(() => undefined);
  }, [updateGlobalSettings]);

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

  const openSettings = useCallback((section?: string, trigger?: HTMLElement | null): void => {
    settingsTriggerRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setSettingsSection(section);
    setPaletteOpen(false);
    setDrawerOpen(false);
    setPage('settings');
  }, []);

  const closeSettings = useCallback((): void => {
    setPage('day');
    const trigger = settingsTriggerRef.current;
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
      else document.querySelector<HTMLElement>('.settings-button')?.focus();
    });
  }, []);

  useEffect(() => {
    if (!hasToken()) return;
    void api<GlobalSettings>('/api/settings').then((loaded) => {
      setSettings(loaded);
      let storedLocaleValue: string | null = null;
      let storedTheme: string | null = null;
      try {
        storedLocaleValue = window.localStorage.getItem(LOCALE_KEY);
        storedTheme = window.localStorage.getItem(THEME_KEY);
      } catch { /* storage may be unavailable */ }
      if (!storedLocaleValue && loaded.locale !== 'en') setLocale(loaded.locale);
      if (!storedTheme && loaded.theme !== 'dark') setThemeState(loaded.theme);
    }).catch(() => undefined);
  }, [setLocale]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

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

  /** Merge a range of day summaries into the cache used by the day list and the calendar. */
  const loadDays = useCallback(async (id: string, from?: string, to?: string, replace = false): Promise<void> => {
    const query = new URLSearchParams({ profileId: id });
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    try {
      const result = await api<DaySummaryResponse>(`/api/days?${query.toString()}`);
      setToday(result.today);
      setDays((current) => {
        const next = replace ? new Map<string, DaySummary>() : new Map(current);
        for (const day of result.days) next.set(day.date, day);
        return next;
      });
    } catch { /* the day list keeps what it has */ }
  }, []);

  const refreshDay = useCallback((id: string, day: string): void => {
    if (DATE_RE.test(day)) void loadDays(id, day, day);
  }, [loadDays]);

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
      loadedMonths.current = new Set();
      // The open day can lie outside the default range (e.g. a sample day after today), so fetch it too.
      void loadDays(id, undefined, undefined, true).then(() => loadDays(id, chosenDate, chosenDate));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.profileLoad')); }
    finally { setLoading(false); }
  }, [applyState, loadDays, t]);

  const loadProfiles = useCallback(async (preferred?: string, targetDate?: string): Promise<void> => {
    setLoading(true);
    try {
      const result = await api<{ profiles: Profile[] }>('/api/profiles');
      setProfiles(result.profiles);
      if (result.profiles.length === 0) { setState(null); setProfileId(''); return; }
      const params = new URLSearchParams(window.location.search);
      const wanted = preferred ?? params.get('profile') ?? result.profiles[0]?.id ?? '';
      const selected = result.profiles.find((profile) => profile.id === wanted) ?? result.profiles[0];
      const linkedDate = params.get('date');
      if (selected) await openProfile(selected.id, targetDate ?? (linkedDate && DATE_RE.test(linkedDate) ? linkedDate : undefined));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('error.profilesLoad')); }
    finally { setLoading(false); }
  }, [openProfile, t]);

  useEffect(() => {
    if (!hasToken()) { setLoading(false); return; }
    void loadProfiles();
  }, [loadProfiles]);

  const loadMonth = useCallback((year: number, monthIndex: number): void => {
    if (!profileId) return;
    const key = `${year}-${monthIndex}`;
    if (loadedMonths.current.has(key)) return;
    loadedMonths.current.add(key);
    const [from, to] = monthRange(year, monthIndex);
    void loadDays(profileId, from, to);
  }, [loadDays, profileId]);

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
      refreshDay(state.profile.id, date);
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
    finally {
      setBusy(false);
      refreshDay(state.profile.id, date);
    }
  };

  const changeTimezone = async (nextTimezone: string): Promise<void> => {
    if (!state) return;
    await api(`/api/profile/${encodeURIComponent(state.profile.id)}`, { method: 'PATCH', body: { timezone: nextTimezone } });
    await updateGlobalSettings({ timezone: nextTimezone });
    await reloadCurrent();
    loadedMonths.current = new Set();
    void loadDays(state.profile.id, undefined, undefined, true);
  };

  const reloadForDate = async (errorKey: 'work.error' | 'error.changeDate'): Promise<void> => {
    if (!state) return;
    try {
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(date)}`);
      applyState(next);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t(errorKey)); }
  };

  const changeWorkFilter = async (changes: { clientId: string | null; projectId: string | null }): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      await api(`/api/profile/${encodeURIComponent(state.profile.id)}`, {
        method: 'PATCH', body: { activeClientId: changes.clientId, activeProjectId: changes.projectId },
      });
      await reloadForDate('work.error');
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('work.error')); }
    finally { setBusy(false); }
  };

  const reloadWork = async (): Promise<void> => {
    setBusy(true);
    try { await reloadForDate('work.error'); } finally { setBusy(false); }
  };

  const changeDate = async (nextDate: string): Promise<void> => {
    if (!state || !DATE_RE.test(nextDate)) return;
    setDate(nextDate);
    setDrawerOpen(false);
    setBusy(true);
    try {
      const next = await api<ReviewState>(`/api/state?profileId=${encodeURIComponent(state.profile.id)}&date=${encodeURIComponent(nextDate)}`);
      applyState(next);
      if (!days.has(nextDate)) refreshDay(state.profile.id, nextDate);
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

  const finalize = async (): Promise<void> => {
    if (!state) return;
    setBusy(true);
    try {
      await api('/api/finalize', { method: 'POST', body: { profileId: state.profile.id, selectionId: state.selection.id } });
      setToast(t('output.finalizedToast'));
      await reloadCurrent();
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('output.finalizeError')); }
    finally { setBusy(false); }
  };

  const showSidebar = (): void => {
    if (sidebarFits) setSidebarHidden(false);
    else setDrawerOpen(true);
  };

  const toggleSidebar = (): void => {
    if (sidebarFits) setSidebarHidden((value) => !value);
    else setDrawerOpen((value) => !value);
  };

  // App-wide shortcuts. Each is skipped while a text field has focus so typing is never hijacked.
  const shortcutsRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  shortcutsRef.current = (event: KeyboardEvent): void => {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.altKey && !event.shiftKey && event.key === ',') {
      event.preventDefault();
      if (page === 'settings') closeSettings(); else openSettings();
      return;
    }
    if (!state || page !== 'day') return;
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      setPaletteOpen((value) => !value);
      return;
    }
    if (mod && !event.altKey && !event.shiftKey && event.key === '\\') {
      event.preventDefault();
      toggleSidebar();
      return;
    }
    if (event.key === 'Escape' && !event.defaultPrevented) {
      if (document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"], [role="alertdialog"]')) return;
      if (drawerOpen) { setDrawerOpen(false); return; }
      if (outputOpen && !wide) setOutputOpen(false);
    }
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => shortcutsRef.current(event);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const pinnedIds = useMemo(() => (state ? pinnedEvidenceIds(state) : new Set<string>()), [state]);
  const colors = useMemo(() => (state ? projectColorMap(state) : new Map<string, string>()), [state]);
  const evidenceActivities = useMemo(() => (state ? evidenceActivityMap(state.activities) : new Map()), [state]);
  const dayList = useMemo(() => [...days.values()], [days]);

  if (!hasToken()) {
    return (
      <main className="locked-screen flex h-dvh flex-col bg-background text-foreground">
        <div className="app-drag h-[52px] shrink-0" />
        <div className="flex flex-1 items-center justify-center px-6 pb-[52px]">
          <div className="w-full max-w-[420px]">
            <LogoMark className="size-6 text-foreground" />
            <h1 className="mt-5 text-[20px] font-semibold tracking-[-0.01em]">{t('locked.title')}</h1>
            <p className="mt-2 leading-relaxed text-muted-foreground">
              {t('locked.body', { demo: 'npm run demo', review: 'daydiff review --profile work' })}
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (loading && !state && profiles.length === 0) {
    return (
      <BrandScreen>
        <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t('loading.reading')}</p>
      </BrandScreen>
    );
  }

  if (profiles.length === 0) {
    return (
      <>
        {error && (
          <div className="error-banner error-banner-global fixed inset-x-4 top-14 z-[500] mx-auto flex max-w-xl items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-popover px-3 py-2 text-destructive shadow-pop" role="alert">
            <span>{error}</span>
            <Button variant="ghost" size="iconSm" aria-label={t('common.dismiss')} onClick={() => setError('')}><X /></Button>
          </div>
        )}
        <Onboarding theme={resolvedTheme(theme)} setTheme={(next) => changeTheme(next)} onReady={async (id, targetDate) => { await loadProfiles(id, targetDate); }} onError={setError} />
      </>
    );
  }

  if (!state) {
    return (
      <BrandScreen>
        {error && <div className="error-banner rounded-md border border-destructive/40 px-3 py-2 text-destructive" role="alert">{error}</div>}
        <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t('loading.preparing')}</p>
      </BrandScreen>
    );
  }

  const resolved = resolvedTheme(theme);
  const unreadable = state.sources.filter((source) => Boolean(source.lastError)).length;
  const sourceStatus = { ready: state.sources.filter((source) => source.enabled !== false && !source.lastError).length, total: state.sources.length, unreadable };
  const reviewed = days.get(date)?.reviewed ?? false;
  const compact = !sidebarFits;
  const sidebarVisible = sidebarFits && !sidebarHidden;
  const currentToday = today ?? todayInTimezone(state.profile.timezone);

  const errorBanner = error && (
    <div className="error-banner mx-4 mt-3 flex items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 py-1.5 pl-3 pr-1.5 text-destructive" role="alert">
      <span>{error}</span>
      <Button variant="ghost" size="iconSm" aria-label={t('common.dismiss')} onClick={() => setError('')}><X /></Button>
    </div>
  );

  const toastNode = toast && (
    <div className="toast fixed bottom-5 left-1/2 z-[500] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-border bg-popover px-3 py-2 font-medium text-foreground shadow-pop" role="status" aria-live="polite">
      <Check className="size-3.5 text-brand" />
      {toast}
    </div>
  );

  if (page === 'settings') {
    return (
      <div className="app-shell h-dvh overflow-hidden bg-background text-foreground">
        <SettingsPage
          initialSection={settingsSection}
          onClose={closeSettings}
          state={state}
          profiles={profiles}
          profileId={profileId}
          onProfileChange={(id) => { void openProfile(id); }}
          locale={locale}
          setLocale={changeLocale}
          theme={theme}
          setTheme={changeTheme}
          settings={settings}
          updateSettings={updateGlobalSettings}
          onTimezoneChange={changeTimezone}
          onChanged={reloadCurrent}
          onPurged={async () => { setPage('day'); await loadProfiles(); }}
          onError={setError}
          onToast={setToast}
        />
        {error && <div className="fixed inset-x-0 top-12 z-[500] mx-auto max-w-xl">{errorBanner}</div>}
        {toastNode}
      </div>
    );
  }

  const paletteActions: PaletteAction[] = [
    { id: 'today', label: t('palette.goToday'), icon: <CalendarDays className="size-3.5" />, run: () => { void changeDate(currentToday); } },
    { id: 'previous', label: t('top.previousDay'), icon: <ChevronLeft className="size-3.5" />, run: () => { void changeDate(addCalendarDays(date, -1)); } },
    { id: 'next', label: t('top.nextDay'), icon: <ChevronRight className="size-3.5" />, run: () => { void changeDate(addCalendarDays(date, 1)); } },
    { id: 'finalize', label: t('day.finalize'), icon: <Check className="size-3.5" />, run: () => { void finalize(); } },
    { id: 'output', label: outputOpen ? t('output.hidePanel') : t('output.showPanel'), icon: <PanelRight className="size-3.5" />, hint: '', run: () => setOutputOpen((value) => !value) },
    { id: 'sidebar', label: sidebarVisible || drawerOpen ? t('days.hideSidebar') : t('days.showSidebar'), icon: <PanelLeft className="size-3.5" />, hint: '⌘\\', run: toggleSidebar },
    { id: 'theme', label: t('nav.switchTheme', { mode: t(resolved === 'dark' ? 'nav.lightMode' : 'nav.darkMode') }), icon: <Moon className="size-3.5" />, run: () => changeTheme(resolved === 'dark' ? 'light' : 'dark') },
    { id: 'settings', label: t('nav.settings'), icon: <Settings className="size-3.5" />, hint: '⌘,', run: () => openSettings() },
  ];

  const sidebarProps = {
    profiles, profileId,
    onProfileChange: (id: string) => { setDrawerOpen(false); void openProfile(id); },
    days, today: currentToday, selectedDate: date,
    onSelectDate: (next: string) => { void changeDate(next); },
    view: daysView, onViewChange: setDaysView, onMonthView: loadMonth,
    timezone: state.profile.timezone, sourceStatus,
    onOpenSettings: (trigger?: HTMLElement | null) => openSettings(undefined, trigger),
    onOpenPalette: () => { setDrawerOpen(false); setPaletteOpen(true); },
  };

  return (
    <div className="app-shell flex h-dvh overflow-hidden bg-background text-foreground">
      {sidebarVisible && <Sidebar {...sidebarProps} onCollapse={() => setSidebarHidden(true)} className="w-[248px] shrink-0" />}

      {compact && drawerOpen && (
        <>
          <div className="drawer-backdrop fixed inset-0 z-40 bg-black/50 animate-fade-in" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <Sidebar {...sidebarProps} onCollapse={() => setDrawerOpen(false)} className="sidebar-drawer fixed inset-y-0 left-0 z-50 w-[min(280px,86vw)] shadow-pop animate-slide-in-left" />
        </>
      )}

      <div className="main-column flex min-w-0 flex-1 flex-col">
        <DayHeader
          date={date}
          timezone={state.profile.timezone}
          busy={busy}
          reviewed={reviewed}
          theme={resolved}
          outputOpen={outputOpen}
          sidebarHidden={!sidebarVisible}
          compact={compact}
          onChangeDate={(next) => { void changeDate(next); }}
          onUndo={() => { void undo(); }}
          onFinalize={() => { void finalize(); }}
          onToggleTheme={() => changeTheme(resolved === 'dark' ? 'light' : 'dark')}
          onToggleOutput={() => setOutputOpen((value) => !value)}
          onShowSidebar={showSidebar}
        />
        {errorBanner}
        <main className={cn('workspace min-h-0 flex-1 overflow-y-auto', busy && 'is-busy')} aria-busy={busy}>
          <div className="mx-auto w-full max-w-[820px] px-4 pb-20 sm:px-7">
            <DayTimeline
              state={state}
              selectedIds={selectedIds}
              pinnedIds={pinnedIds}
              colors={colors}
              evidenceActivities={evidenceActivities}
              filters={<WorkContextBar state={state} busy={busy} onFilterChange={changeWorkFilter} onChanged={reloadWork} onError={setError} onToast={setToast} />}
            />
            <ThreadPanel state={state} selectedIds={selectedIds} selectedParts={selectedParts} pinnedIds={pinnedIds} busy={busy}
              onToggle={toggleThread} onTogglePart={togglePart} onDelete={(id) => { void deleteEvidence(id); }} />
            <ActivityPanel state={state} selectedIds={selectedIds} date={date} busy={busy} colors={colors}
              onChanged={reloadCurrent} onError={setError} onToast={setToast} />
          </div>
        </main>
      </div>

      <div
        className={cn('output-slot min-h-0', wide ? 'w-[400px] shrink-0 border-l border-border' : 'fixed inset-y-0 right-0 z-40 w-[min(420px,100vw)] border-l border-border shadow-pop animate-slide-in-right')}
        hidden={!outputOpen}
      >
        <OutputPanel
          state={state}
          locale={locale}
          selectionId={state.selection.id}
          busy={busy}
          className="h-full"
          onClose={wide ? undefined : () => setOutputOpen(false)}
          onChanged={reloadCurrent}
          onError={setError}
          onToast={setToast}
        />
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        actions={paletteActions}
        days={dayList}
        onSelectDate={(next) => { void changeDate(next); }}
      />
      {toastNode}
    </div>
  );
}
