import {
  ArrowLeft, ArrowRight, Briefcase, Building2, Check, Globe2, Lock, Moon, Plus, ShieldCheck, Sparkles, Sun, Trash2, UserRound,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { WORK_ROLES, type ProviderId, type ProviderStatus, type WorkMode } from '../contracts.js';
import { api, fetchProviders, setProviderPreferences } from './api.js';
import { Button } from './components/ui/button.js';
import { Checkbox } from './components/ui/checkbox.js';
import { Disclosure } from './components/ui/disclosure.js';
import { Input } from './components/ui/input.js';
import { Label } from './components/ui/label.js';
import { LanguageSelect } from './components/ui/language-select.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { Switch } from './components/ui/switch.js';
import { cn } from './components/ui/utils.js';
import { LOCALES, useI18n, type TranslationKey } from './i18n.js';
import { LogoMark } from './Icons.js';
import { ProviderIcon } from './ProviderIcons.js';
import { QuickStart } from './onboarding/QuickStart.js';
import type { Theme } from './theme.js';

interface Props {
  onReady: (profileId: string, date?: string) => Promise<void>;
  onError: (message: string) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

interface SetupRow {
  id: number;
  client: string;
  project: string;
  role: string;
}

const DAYS = [[1, 'day.mon'], [2, 'day.tue'], [3, 'day.wed'], [4, 'day.thu'], [5, 'day.fri'], [6, 'day.sat'], [0, 'day.sun']] as const;
const WORK_MODES: WorkMode[] = ['company_employee', 'outsourcing', 'personal'];

function kindForMode(mode: WorkMode): 'work' | 'client' | 'personal' {
  return mode === 'outsourcing' ? 'client' : mode === 'personal' ? 'personal' : 'work';
}

export function Onboarding({ onReady, onError, theme, setTheme }: Props) {
  const { t, locale, setLocale } = useI18n();
  const [workMode, setWorkMode] = useState<WorkMode>('company_employee');
  const [name, setName] = useState(t('onboarding.defaultName'));
  const [id, setId] = useState('work');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Bucharest');
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [holidays, setHolidays] = useState('');
  const [clientBoundary, setClientBoundary] = useState('');
  const [root, setRoot] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [noDiacritics, setNoDiacritics] = useState(false);
  const [rows, setRows] = useState<SetupRow[]>([{ id: 1, client: '', project: '', role: '' }]);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [selectedProviders, setSelectedProviders] = useState<Set<ProviderId>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void fetchProviders()
      .then((result) => { if (!cancelled) setProviders(result.providers); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const toggleProvider = (providerId: ProviderId): void => {
    setSelectedProviders((current) => {
      const next = new Set(current);
      if (next.has(providerId)) next.delete(providerId); else next.add(providerId);
      return next;
    });
  };

  const chooseMode = (mode: WorkMode): void => {
    setWorkMode(mode);
    if (id === 'work' || id === 'client' || id === 'personal') setId(kindForMode(mode));
    if (mode === 'outsourcing' && rows.length === 0) setRows([{ id: 1, client: '', project: '', role: '' }]);
  };

  const addRow = (): void => {
    setRows((current) => [...current, { id: (current.at(-1)?.id ?? 0) + 1, client: '', project: '', role: '' }]);
  };

  const removeRow = (rowId: number): void => {
    setRows((current) => current.length <= 1 ? current.map((row) => row.id === rowId ? { ...row, client: '', project: '', role: '' } : row) : current.filter((row) => row.id !== rowId));
  };

  const updateRow = (rowId: number, changes: Partial<Omit<SetupRow, 'id'>>): void => {
    setRows((current) => current.map((row) => row.id === rowId ? { ...row, ...changes } : row));
  };

  const create = async (skipSetup = false): Promise<void> => {
    if (!name.trim() || !id.trim()) { onError(t('error.profileRequired')); return; }
    setBusy(true);
    try {
      const profileId = id.trim();
      await api('/api/profiles', {
        method: 'POST', body: {
          id: profileId, name: name.trim(), kind: kindForMode(workMode), workMode, locale, timezone, workingDays,
          holidays: holidays.split(',').map((value) => value.trim()).filter(Boolean),
          clientBoundary: clientBoundary.trim() || null,
          authorizedRoots: root.trim() ? [root.trim()] : [],
          exclusions: exclusions.split(',').map((value) => value.trim()).filter(Boolean), noDiacritics,
        },
      });
      if (!skipSetup) {
        const clientIds = new Map<string, string>();
        for (const row of rows) {
          const clientName = row.client.trim();
          const projectName = row.project.trim();
          if (!clientName && !projectName) continue;
          let clientId: string | null = null;
          if (clientName) {
            const key = clientName.toLowerCase();
            const cached = clientIds.get(key);
            if (cached) clientId = cached;
            else {
              const created = await api<{ id: string }>('/api/clients', { method: 'POST', body: { profileId, name: clientName } });
              clientId = created.id;
              clientIds.set(key, created.id);
            }
          }
          if (projectName) {
            await api('/api/projects', {
              method: 'POST', body: { profileId, name: projectName, clientId, role: row.role || null },
            });
          }
        }
      }
      if (selectedProviders.size > 0) {
        await setProviderPreferences(profileId, [...selectedProviders].map((providerId) => ({ providerId, enabled: true })));
      }
      await onReady(profileId);
    } catch (error) { onError(error instanceof Error ? error.message : t('error.profileCreate')); }
    finally { setBusy(false); }
  };

  const sample = async (): Promise<void> => {
    setBusy(true);
    try {
      await api('/api/demo/seed', { method: 'POST', body: {} });
      await onReady('work', '2027-01-08');
    } catch (error) { onError(error instanceof Error ? error.message : t('error.sample')); }
    finally { setBusy(false); }
  };

  const roleLabel = (role: string): string => {
    const key = `work.role.${role}` as TranslationKey;
    const translated = t(key);
    return translated === key ? role : translated;
  };

  const modeIcon = (mode: WorkMode) => {
    if (mode === 'outsourcing') return <Briefcase className="size-4" />;
    if (mode === 'personal') return <UserRound className="size-4" />;
    return <Building2 className="size-4" />;
  };

  return (
    <div className="onboarding-shell flex h-dvh flex-col bg-background text-foreground">
      <header className="app-drag traffic-pad flex h-[52px] shrink-0 items-center gap-2 border-b border-border pr-3">
        <LogoMark className="size-5 text-foreground" />
        <span className="font-semibold">Daydiff</span>
        <span className="flex-1" />
        <LanguageSelect triggerClassName="h-7 border-transparent bg-transparent hover:bg-accent" />
        <Button
          variant="ghost"
          size="iconSm"
          className="theme-toggle"
          aria-label={t('nav.switchTheme', { mode: t(theme === 'dark' ? 'nav.lightMode' : 'nav.darkMode') })}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          {theme === 'dark' ? <Sun /> : <Moon />}
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!manual ? (
          <main className="onboarding-quick flex min-h-full items-start justify-center px-5 pb-16 pt-12 sm:px-8 sm:pt-[12vh]">
            <QuickStart
              busy={busy}
              setBusy={setBusy}
              onReady={onReady}
              onError={onError}
              onManual={() => setManual(true)}
              onSample={() => { void sample(); }}
            />
          </main>
        ) : (
        <main className="onboarding animate-rise mx-auto grid w-full max-w-[1040px] items-start gap-10 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:gap-16 lg:pt-16">
          <section className="onboarding-intro lg:sticky lg:top-16" aria-labelledby="onboarding-title">
            <Button variant="ghost" size="sm" className="onboarding-back -ml-2 mb-4 text-muted-foreground" onClick={() => setManual(false)}>
              <ArrowLeft />
              {t('setup.back')}
            </Button>
            <h1 id="onboarding-title" className="text-balance text-[24px] font-semibold leading-[1.2] tracking-[-0.02em]">
              {t('onboarding.title')}
            </h1>
            <p className="mt-3 text-pretty leading-relaxed text-muted-foreground">
              {t('onboarding.subtitle')}
            </p>

            <ul className="mt-6 space-y-2.5">
              {([
                [Lock, 'onboarding.localOnly', 'onboarding.localOnlyBody'],
                [UserRound, 'onboarding.noAccount', 'onboarding.noAccountBody'],
                [ShieldCheck, 'onboarding.readOnly', 'onboarding.readOnlyBody'],
              ] as const).map(([Icon, title, body]) => (
                <li key={title} className="onboarding-trust-item flex items-start gap-2.5">
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-faint" />
                  <span className="text-[12.5px] leading-relaxed text-muted-foreground">
                    <strong className="font-medium text-secondary-foreground">{t(title)}.</strong> {t(body)}
                  </span>
                </li>
              ))}
            </ul>

            <section className="mt-8" aria-labelledby="onboarding-how">
              <h2 id="onboarding-how" className="text-[12px] text-faint">{t('onboarding.howTitle')}</h2>
              <ol className="mt-2.5 space-y-3 border-l border-border pl-4">
                {([['onboarding.how1', 'onboarding.how1Body'], ['onboarding.how2', 'onboarding.how2Body'], ['onboarding.how3', 'onboarding.how3Body']] as const).map(([title, body]) => (
                  <li key={title}>
                    <strong className="block font-medium">{t(title)}</strong>
                    <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted-foreground">{t(body)}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="onboarding-options mt-8">
              <button
                type="button"
                disabled={busy}
                onClick={() => { void sample(); }}
                className="group flex w-full items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-3 text-left transition-colors hover:bg-accent disabled:opacity-50"
              >
                <Sparkles className="size-4 shrink-0 text-brand" />
                <span className="min-w-0 flex-1">
                  <strong className="block font-medium text-foreground">{t('onboarding.trySample')}</strong>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-muted-foreground">{t('onboarding.trySampleBody')}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
              </button>
            </section>
          </section>

          <section className="onboarding-card" aria-labelledby="onboarding-form-title">
            <header className="onboarding-panel-head mb-6">
              <h2 id="onboarding-form-title" className="text-[16px] font-semibold">{t('onboarding.createTitle')}</h2>
              <p className="mt-1 leading-relaxed text-muted-foreground">{t('onboarding.createSubtitle')}</p>
            </header>

            <form className="onboarding-form space-y-7" onSubmit={(event) => { event.preventDefault(); void create(false); }}>
              <fieldset className="kind-picker work-mode-picker">
                <legend className="text-[13px] font-semibold">{t('onboarding.workModeTitle')}</legend>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t('onboarding.workModeSubtitle')}</p>
                <div className="work-mode-cards mt-2.5 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card" role="radiogroup" aria-label={t('onboarding.workModeTitle')}>
                  {WORK_MODES.map((mode) => {
                    const active = workMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-pressed={active}
                        className={cn('work-mode-card flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors', active ? 'is-active bg-accent' : 'hover:bg-accent/60')}
                        onClick={() => chooseMode(mode)}
                      >
                        <span className={cn('mt-[3px] size-3.5 shrink-0 rounded-full border', active ? 'border-[4.5px] border-brand' : 'border-input')} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <strong className="flex items-center gap-2 font-medium text-foreground">
                            <span className="text-muted-foreground [&>svg]:size-3.5">{modeIcon(mode)}</span>
                            {t(`onboarding.workMode.${mode}` as TranslationKey)}
                          </strong>
                          <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted-foreground">{t(`onboarding.workMode.${mode}Body` as TranslationKey)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <section className="work-setup" aria-labelledby="work-setup-title">
                <h3 id="work-setup-title" className="font-semibold">{t('onboarding.workSetupTitle')}</h3>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t('onboarding.workSetupSubtitle')}</p>
                <div className="mt-2.5 overflow-hidden rounded-lg border border-border bg-card">
                  <div className="work-setup-list divide-y divide-border">
                    {rows.map((row, index) => (
                      <div key={row.id} className="work-setup-row grid gap-2.5 p-3 sm:grid-cols-[1fr_1fr_150px_auto] sm:items-end">
                        <div className="grid gap-1.5">
                          <Label htmlFor={`setup-client-${row.id}`}>{workMode === 'outsourcing' ? t('onboarding.workSetupClient') : t('work.clientOptional')}</Label>
                          <Input
                            id={`setup-client-${row.id}`}
                            value={row.client}
                            placeholder={t('onboarding.clientPlaceholder')}
                            onChange={(event) => updateRow(row.id, { client: event.target.value })}
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor={`setup-project-${row.id}`}>{t('onboarding.workSetupProject')}</Label>
                          <Input
                            id={`setup-project-${row.id}`}
                            value={row.project}
                            placeholder={t('onboarding.projectPlaceholder')}
                            onChange={(event) => updateRow(row.id, { project: event.target.value })}
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label htmlFor={`setup-role-${row.id}`}>{t('onboarding.workSetupRole')}</Label>
                          <Select value={row.role || '__none__'} onValueChange={(value) => updateRow(row.id, { role: value === '__none__' ? '' : value })}>
                            <SelectTrigger id={`setup-role-${row.id}`} aria-label={t('onboarding.workSetupRole')}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">{t('work.noRole')}</SelectItem>
                              {WORK_ROLES.map((role) => <SelectItem key={role} value={role}>{roleLabel(role)}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="justify-self-end text-muted-foreground hover:text-destructive"
                          aria-label={`${t('onboarding.removeRow')} ${index + 1}`}
                          onClick={() => removeRow(row.id)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                  </div>
                  <div className="work-setup-actions border-t border-border px-1.5 py-1.5">
                    <Button variant="ghost" size="sm" onClick={addRow}>
                      <Plus />
                      {t('onboarding.addProjectRow')}
                    </Button>
                  </div>
                </div>
              </section>

              <section className="onboarding-grid grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="onboarding-name">{t('onboarding.profileName')}</Label>
                  <Input
                    id="onboarding-name"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (id === 'work' || id === 'client' || id === 'personal') setId(event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile');
                    }}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="onboarding-language">{t('onboarding.language')}</Label>
                  <Select value={locale} onValueChange={(value) => setLocale(value as typeof locale)}>
                    <SelectTrigger id="onboarding-language" aria-label={t('onboarding.language')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LOCALES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="onboarding-timezone">{t('onboarding.timezone')}</Label>
                  <Input id="onboarding-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} />
                </div>
              </section>

              {providers.length > 0 && (
                <fieldset className="onboarding-providers">
                  <legend className="text-[13px] font-semibold">{t('onboarding.providersTitle')}</legend>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t('onboarding.providersNote')}</p>
                  <div className="provider-picker-grid mt-2.5 grid overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2">
                    {providers.map((provider) => {
                      const active = selectedProviders.has(provider.id);
                      return (
                        <button
                          key={provider.id}
                          type="button"
                          className={cn(
                            'provider-picker-card -mb-px -mr-px flex items-center gap-2.5 border-b border-r border-border px-3 py-2 text-left transition-colors hover:bg-accent/60',
                            active && 'is-active',
                          )}
                          aria-pressed={active}
                          onClick={() => toggleProvider(provider.id)}
                        >
                          <span className={`provider-icon flex size-5 shrink-0 items-center justify-center provider-icon-${provider.brandIconKey}`}>
                            <ProviderIcon providerId={provider.brandIconKey} size={16} />
                          </span>
                          <span className="provider-picker-copy min-w-0 flex-1">
                            <strong className="block truncate font-medium">{provider.label}</strong>
                            <span className="block text-[11.5px] leading-snug text-muted-foreground">
                              {provider.available ? t('providers.available') : t('providers.notFound')}
                            </span>
                          </span>
                          <span className={cn('flex size-[15px] shrink-0 items-center justify-center rounded-[4px] border', active ? 'border-brand bg-brand text-background' : 'border-input text-transparent')} aria-hidden="true">
                            <Check className="size-3" strokeWidth={3} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <Disclosure title={t('onboarding.defaults')} className="onboarding-advanced bg-card">
                <div className="onboarding-advanced-body space-y-4 pt-1">
                  <div className="onboarding-grid grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor="onboarding-id">{t('onboarding.profileId')}</Label>
                      <Input id="onboarding-id" value={id} onChange={(event) => setId(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="onboarding-client">{t('onboarding.clientBoundary')}</Label>
                      <Input id="onboarding-client" placeholder={t('onboarding.clientBoundaryPlaceholder')} value={clientBoundary} onChange={(event) => setClientBoundary(event.target.value)} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="onboarding-root">{t('onboarding.root')}</Label>
                      <Input id="onboarding-root" placeholder={t('onboarding.rootPlaceholder')} value={root} onChange={(event) => setRoot(event.target.value)} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="onboarding-holidays">{t('onboarding.holidays')}</Label>
                      <Input id="onboarding-holidays" placeholder={t('onboarding.holidaysPlaceholder')} value={holidays} onChange={(event) => setHolidays(event.target.value)} />
                    </div>
                    <div className="grid gap-1.5 sm:col-span-2">
                      <Label htmlFor="onboarding-exclusions">{t('onboarding.exclusions')}</Label>
                      <Input id="onboarding-exclusions" placeholder={t('onboarding.exclusionsPlaceholder')} value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
                    </div>
                  </div>
                  <fieldset className="days-picker">
                    <legend className="mb-1.5 text-[12px] text-muted-foreground">{t('onboarding.workingDays')}</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {DAYS.map(([value, label]) => (
                        <label key={value} className="inline-check flex cursor-pointer items-center gap-1.5 text-secondary-foreground">
                          <Checkbox
                            aria-label={t(label)}
                            checked={workingDays.includes(value)}
                            onCheckedChange={(checked) => setWorkingDays((current) => checked === true ? [...current, value] : current.filter((day) => day !== value))}
                          />
                          {t(label)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="inline-check flex items-center gap-2.5">
                    <Switch id="onboarding-nodiacritics" aria-label={t('onboarding.noDiacritics')} checked={noDiacritics} onCheckedChange={setNoDiacritics} />
                    <Label htmlFor="onboarding-nodiacritics" className="cursor-pointer text-[13px] text-secondary-foreground">{t('onboarding.noDiacritics')}</Label>
                  </div>
                </div>
              </Disclosure>

              <div className="form-actions flex flex-wrap items-center gap-2 border-t border-border pt-5">
                <Button type="submit" variant="primary" size="lg" disabled={busy}>
                  {t('onboarding.createButton')}
                </Button>
                <Button type="button" variant="ghost" size="lg" disabled={busy} onClick={() => { void create(true); }}>
                  {t('onboarding.skipSetup')}
                </Button>
                <span className="micro-copy flex basis-full items-start gap-2 pt-1 text-[12px] leading-relaxed text-faint">
                  <Globe2 className="mt-0.5 size-3.5 shrink-0" />
                  {t('onboarding.createNote')}
                </span>
              </div>
            </form>
          </section>
        </main>
        )}
      </div>
    </div>
  );
}
