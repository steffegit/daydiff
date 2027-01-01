import { ArrowRight, FileText, ListChecks, Loader2, Moon, Settings, ShieldCheck, Sun, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Evidence, GlobalSettings, GlobalSettingsPatch, Locale, Profile, ReviewState, ThemePreference } from '../contracts.js';
import { ActivityPanel } from './ActivityPanel.js';
import { api, hasToken } from './api.js';
import { DayBar } from './components/DayBar.js';
import { FlowSteps, type FlowStep } from './components/FlowSteps.js';
import { Button } from './components/ui/button.js';
import { LanguageSelect } from './components/ui/language-select.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { Tooltip, TooltipProvider } from './components/ui/tooltip.js';
import { cn } from './components/ui/utils.js';
import { I18nProvider, useI18n } from './i18n.js';
import { LogoMark } from './Icons.js';
import { Onboarding } from './Onboarding.js';
import { OutputPanel } from './OutputPanel.js';
import { SettingsDialog } from './settings/SettingsDialog.js';
import { ThreadPanel } from './ThreadPanel.js';
import { addCalendarDays, formatDuration } from './time.js';
import { WorkContextBar } from './work/WorkContextBar.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCALE_KEY = 'daydiff.locale';
const THEME_KEY = 'daydiff.theme';
type View = 'review' | 'output';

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
  const [view, setView] = useState<View>('review');
  const [activeStep, setActiveStep] = useState<FlowStep>('day');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<string | undefined>(undefined);
  const [settings, setSettings] = useState<GlobalSettings>(FALLBACK_SETTINGS);
  const [theme, setThemeState] = useState<ThemePreference>(() => {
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

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === ',' && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setSettingsOpen(true);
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
      if (!storedTheme && loaded.theme !== 'dark') setThemeState(loaded.theme);
    }).catch(() => undefined);
  }, [setLocale]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (view !== 'review') return undefined;
    const onScroll = (): void => {
      const review = document.getElementById('step-review');
      const evidence = document.getElementById('step-evidence');
      if (review && review.getBoundingClientRect().top <= 180) setActiveStep('review');
      else if (evidence && evidence.getBoundingClientRect().top <= 220) setActiveStep('evidence');
      else setActiveStep('day');
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [view, state]);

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
  }, [applyState, t]);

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
  }, [openProfile, t]);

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

  const settingsTriggerRef = useRef<HTMLElement | null>(null);
  const openSettings = (section?: string, trigger?: HTMLElement | null): void => {
    settingsTriggerRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setSettingsSection(section);
    setSettingsOpen(true);
  };

  const goToStep = (step: FlowStep): void => {
    if (step === 'output') {
      setView('output');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (view !== 'review') setView('review');
    window.requestAnimationFrame(() => {
      const id = step === 'day' ? 'step-day' : step === 'evidence' ? 'step-evidence' : 'step-review';
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  if (!hasToken()) {
    return (
      <main className="locked-screen flex min-h-dvh flex-col items-center justify-center gap-5 bg-background p-6">
        <div className="locked-card w-full max-w-[480px] rounded-2xl border border-border bg-card p-7 shadow-pop sm:p-8">
          <div className="brand-block mb-6 flex items-center gap-3">
            <LogoMark className="brand-mark size-9 text-brand" />
            <div>
              <p className="wordmark text-[18px] font-semibold tracking-tight">Daydiff</p>
              <span className="block text-[12.5px] text-muted-foreground">{t('brand.caption')}</span>
            </div>
          </div>
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-brand">{t('locked.eyebrow')}</p>
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{t('locked.title')}</h1>
          <p className="mt-3 text-[14.5px] leading-relaxed text-muted-foreground">{t('locked.body', { demo: 'npm run demo', review: 'daydiff review --profile work' })}</p>
        </div>
      </main>
    );
  }

  if (loading && !state && profiles.length === 0) {
    return (
      <main className="loading-screen flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-muted-foreground">
        <div className="brand-block flex items-center gap-3">
          <LogoMark className="brand-mark size-9 text-brand" />
          <p className="wordmark text-[18px] font-semibold tracking-tight text-foreground">Daydiff</p>
        </div>
        <p className="flex items-center gap-2 text-[14px]"><Loader2 className="size-4 animate-spin" />{t('loading.reading')}</p>
      </main>
    );
  }

  if (profiles.length === 0) {
    return (
      <>
        {error && (
          <div className="error-banner error-banner-global fixed inset-x-4 top-4 z-[500] mx-auto flex max-w-xl items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-card px-4 py-3 text-[14px] text-destructive shadow-pop" role="alert">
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
      <main className="loading-screen flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-6 text-muted-foreground">
        {error && <div className="error-banner rounded-xl border border-destructive/40 bg-card px-4 py-3 text-[14px] text-destructive" role="alert">{error}</div>}
        <div className="brand-block flex items-center gap-3">
          <LogoMark className="brand-mark size-9 text-brand" />
          <p className="wordmark text-[18px] font-semibold tracking-tight text-foreground">Daydiff</p>
        </div>
        <p className="flex items-center gap-2 text-[14px]"><Loader2 className="size-4 animate-spin" />{t('loading.preparing')}</p>
      </main>
    );
  }

  const unreadable = state.sources.filter((source) => Boolean(source.lastError)).length;
  const includedCount = state.activities.filter((activity) => !activity.excluded && !activity.private && activity.evidence.some((evidence) => selectedIds.has(evidence.id))).length;

  return (
    <div className="app-shell min-h-dvh bg-background text-foreground">
      <aside className="sidebar fixed inset-y-0 left-0 z-40 hidden w-[252px] flex-col border-r border-border bg-sidebar lg:flex">
        <div className="brand-block flex items-center gap-3 px-5 pb-5 pt-6">
          <LogoMark className="brand-mark size-8 text-brand" />
          <div>
            <p className="wordmark text-[17px] font-semibold leading-none tracking-tight">Daydiff</p>
            <span className="brand-caption mt-1 block text-[12px] text-muted-foreground">{t('brand.caption')}</span>
          </div>
        </div>

        <div className="px-4">
          <label className="sidebar-profile block" htmlFor="sidebar-profile">
            <span className="mb-1.5 block px-1 text-[12px] font-medium text-muted-foreground">{t('nav.profile')}</span>
            <Select value={profileId} onValueChange={(id) => { void openProfile(id); }}>
              <SelectTrigger id="sidebar-profile" aria-label={t('nav.profile')} className="h-10 bg-card text-[14px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {profiles.map((profile) => <SelectItem key={profile.id} value={profile.id}>{profile.name} ({kindLabel(profile.kind)})</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
        </div>

        <nav className="side-nav mt-6 flex-1 px-3" aria-label={t('nav.primary')}>
          <p className="px-3 pb-2 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{t('nav.workspace')}</p>
          <div className="space-y-1">
            <button
              type="button"
              className={cn(
                'nav-item flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14.5px] font-medium transition-colors',
                view === 'review' ? 'is-active bg-brand-soft text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
              aria-current={view === 'review' ? 'page' : undefined}
              onClick={() => setView('review')}
            >
              <ListChecks className={cn('size-[18px] shrink-0', view === 'review' && 'text-brand')} />
              <span className="flex-1">{t('nav.review')}</span>
              <span className="nav-count rounded-full bg-muted px-2 py-0.5 text-[12px] tabular-nums text-muted-foreground">{selectedIds.size}</span>
            </button>
            <button
              type="button"
              className={cn(
                'nav-item flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14.5px] font-medium transition-colors',
                view === 'output' ? 'is-active bg-brand-soft text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
              aria-current={view === 'output' ? 'page' : undefined}
              onClick={() => setView('output')}
            >
              <FileText className={cn('size-[18px] shrink-0', view === 'output' && 'text-brand')} />
              <span className="flex-1">{t('nav.output')}</span>
              <span className="nav-count rounded-full bg-muted px-2 py-0.5 text-[12px] tabular-nums text-muted-foreground">{locale.toUpperCase()}</span>
            </button>
          </div>

          <p className="mt-6 px-3 pb-2 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{t('nav.manage')}</p>
          <button
            type="button"
            className="nav-item flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={(event) => openSettings(undefined, event.currentTarget)}
          >
            <Settings className="size-[18px] shrink-0" />
            <span className="flex-1">{t('nav.settings')}</span>
            <span className={cn('nav-status-dot size-2 rounded-full', unreadable > 0 ? 'bg-warning' : 'bg-success')} aria-hidden="true" />
          </button>
        </nav>

        <div className="sidebar-footer border-t border-border p-4">
          <div className="local-note flex items-start gap-2.5 rounded-lg bg-muted/50 p-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
            <div>
              <strong className="block text-[13px] font-medium text-secondary-foreground">{t('nav.localWorkspace')}</strong>
              <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">{t('nav.localNote')}</span>
            </div>
          </div>
        </div>
      </aside>

      <div className="main-shell flex min-h-dvh flex-col lg:pl-[252px]">
        <header className="topbar sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10 lg:py-4">
            <div className="flex items-center gap-2.5 lg:hidden">
              <LogoMark className="size-7 text-brand" />
              <span className="text-[16px] font-semibold tracking-tight">Daydiff</span>
            </div>
            <div className="topbar-heading hidden min-w-0 lg:block">
              <p className="topbar-eyebrow text-[12px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                {view === 'review' ? t('top.dailyWorkspace') : t('top.delivery')}
              </p>
              <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight">
                {view === 'review' ? t('top.reviewHeading') : t('top.output')}
              </h1>
            </div>
            <div className="topbar-controls ml-auto flex items-center gap-2">
              <LanguageSelect onLocaleChange={changeLocale} triggerClassName="h-10 min-w-[124px] bg-card" />
              <Tooltip content={t('nav.switchTheme', { mode: t(resolvedTheme(theme) === 'dark' ? 'nav.lightMode' : 'nav.darkMode') })}>
                <Button
                  variant="outline"
                  size="icon"
                  className="theme-toggle bg-card"
                  aria-label={t('nav.switchTheme', { mode: t(resolvedTheme(theme) === 'dark' ? 'nav.lightMode' : 'nav.darkMode') })}
                  onClick={() => changeTheme(resolvedTheme(theme) === 'dark' ? 'light' : 'dark')}
                >
                  {resolvedTheme(theme) === 'dark' ? <Sun /> : <Moon />}
                </Button>
              </Tooltip>
              <Tooltip content={t('top.undoHint')}>
                <Button variant="outline" className="bg-card" disabled={busy} onClick={() => { void undo(); }}>
                  <Undo2 />
                  <span className="hidden sm:inline">{t('top.undo')}</span>
                </Button>
              </Tooltip>
            </div>
          </div>
          <div className="mx-auto flex w-full max-w-[1120px] items-baseline justify-between gap-3 px-4 pb-3 sm:px-6 lg:hidden">
            <div>
              <h1 className="text-[20px] font-semibold tracking-tight">{view === 'review' ? t('top.reviewHeading') : t('top.output')}</h1>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{view === 'review' ? t('top.reviewSubtitle') : t('top.outputSubtitle')}</p>
            </div>
          </div>
        </header>

        {error && (
          <div className="mx-auto mt-4 flex w-full max-w-[1120px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
            <div className="error-banner flex w-full items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-[14px] text-destructive" role="alert">
              <span>{error}</span>
              <Button variant="ghost" size="iconSm" aria-label={t('common.dismiss')} onClick={() => setError('')}><X /></Button>
            </div>
          </div>
        )}

        <main className={cn('workspace mx-auto w-full max-w-[1120px] flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-16 lg:pt-8', busy && 'is-busy')} aria-busy={busy}>
          <div className="space-y-4">
            <FlowSteps active={view === 'output' ? 'output' : activeStep} selectedCount={selectedIds.size} includedCount={includedCount} onStep={goToStep} />
            <DayBar state={state} date={date} busy={busy} onChangeDate={changeDate} onOpenSources={() => openSettings('sources')} />
            <WorkContextBar state={state} busy={busy} onFilterChange={changeWorkFilter} onChanged={reloadWork} onError={setError} onToast={setToast} />
          </div>

          <div className="mt-6">
            <div className="view-pane review-view space-y-6" hidden={view !== 'review'}>
              <ThreadPanel state={state} selectedIds={selectedIds} selectedParts={selectedParts} busy={busy}
                onToggle={toggleThread} onTogglePart={togglePart} onDelete={(id) => { void deleteEvidence(id); }} />
              <ActivityPanel state={state} selectedIds={selectedIds} date={date} busy={busy}
                onChanged={reloadCurrent} onError={setError} onToast={setToast} />
              <div className="next-step-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-brand-border bg-brand-soft/50 p-5 sm:p-6">
                <div className="min-w-0">
                  <h3 className="text-[17px] font-semibold tracking-tight">{t('steps.nextOutput')}</h3>
                  <p className="mt-1 max-w-xl text-[14px] leading-relaxed text-muted-foreground">{t('steps.nextOutputHint')}</p>
                </div>
                <Button variant="primary" size="lg" onClick={() => goToStep('output')}>
                  {t('steps.nextOutput')}
                  <ArrowRight />
                </Button>
              </div>
            </div>
            <div className="view-pane output-view" hidden={view !== 'output'}>
              <OutputPanel state={state} locale={locale} selectionId={state.selection.id} busy={busy}
                onChanged={reloadCurrent} onError={setError} onToast={setToast} />
            </div>
          </div>
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-sidebar/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden" aria-label={t('nav.primary')}>
        <div className="grid grid-cols-3">
          <button
            type="button"
            className={cn('flex flex-col items-center gap-1 px-2 py-2.5 text-[12px] font-medium transition-colors', view === 'review' ? 'text-brand' : 'text-muted-foreground')}
            aria-current={view === 'review' ? 'page' : undefined}
            onClick={() => setView('review')}
          >
            <ListChecks className="size-5" />
            {t('nav.review')}
          </button>
          <button
            type="button"
            className={cn('flex flex-col items-center gap-1 px-2 py-2.5 text-[12px] font-medium transition-colors', view === 'output' ? 'text-brand' : 'text-muted-foreground')}
            aria-current={view === 'output' ? 'page' : undefined}
            onClick={() => setView('output')}
          >
            <FileText className="size-5" />
            {t('nav.output')}
          </button>
          <button
            type="button"
            className="flex flex-col items-center gap-1 px-2 py-2.5 text-[12px] font-medium text-muted-foreground transition-colors"
            onClick={(event) => openSettings(undefined, event.currentTarget)}
          >
            <Settings className="size-5" />
            {t('nav.settings')}
          </button>
        </div>
      </nav>

      {toast && (
        <div className="toast fixed bottom-20 left-1/2 z-[500] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-[14px] font-medium text-foreground shadow-pop lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialSection={settingsSection}
        returnFocusTo={settingsTriggerRef.current}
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
        onPurged={async () => { await loadProfiles(); }}
        onError={setError}
        onToast={setToast}
      />
    </div>
  );
}
