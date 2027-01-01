import {
  ArrowRight, Briefcase, Building2, Check, Globe2, Lock, Moon, Plus, ShieldCheck, Sparkles, Sun, Trash2, UserRound,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { WORK_ROLES, type ProviderId, type ProviderStatus, type WorkMode } from '../contracts.js';
import { api, fetchProviders, setProviderPreferences } from './api.js';
import { Badge } from './components/ui/badge.js';
import { Button } from './components/ui/button.js';
import { Card } from './components/ui/card.js';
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
    <div className="min-h-dvh bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8 lg:py-5">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-8 text-brand" />
          <div>
            <p className="text-[17px] font-semibold leading-none tracking-tight">Daydiff</p>
            <span className="mt-1 block text-[12px] text-muted-foreground">{t('brand.caption')}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSelect triggerClassName="bg-card" />
          <Button
            variant="outline"
            size="icon"
            className="theme-toggle bg-card"
            aria-label={t('nav.switchTheme', { mode: t(theme === 'dark' ? 'nav.lightMode' : 'nav.darkMode') })}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>

      <main className="onboarding mx-auto grid w-full max-w-6xl items-start gap-8 px-4 pb-16 pt-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10 lg:px-8 lg:pt-8">
        <section className="onboarding-intro" aria-labelledby="onboarding-title">
          <Badge variant="brand" className="mb-4 px-3 py-1 text-[12.5px]">
            <Sparkles className="size-3.5" />
            {t('onboarding.eyebrow')}
          </Badge>
          <h1 id="onboarding-title" className="text-balance text-[32px] font-semibold leading-[1.12] tracking-[-0.03em] sm:text-[40px]">
            {t('onboarding.title')}
          </h1>
          <p className="mt-4 max-w-xl text-pretty text-[16.5px] leading-relaxed text-muted-foreground">
            {t('onboarding.subtitle')}
          </p>

          <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
            <div className="onboarding-trust-item flex items-start gap-2.5 rounded-xl border border-border bg-card p-3.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-success" />
              <div>
                <strong className="block text-[13.5px] font-semibold">{t('onboarding.localOnly')}</strong>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{t('onboarding.localOnlyBody')}</span>
              </div>
            </div>
            <div className="onboarding-trust-item flex items-start gap-2.5 rounded-xl border border-border bg-card p-3.5">
              <UserRound className="mt-0.5 size-4 shrink-0 text-brand" />
              <div>
                <strong className="block text-[13.5px] font-semibold">{t('onboarding.noAccount')}</strong>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{t('onboarding.noAccountBody')}</span>
              </div>
            </div>
            <div className="onboarding-trust-item flex items-start gap-2.5 rounded-xl border border-border bg-card p-3.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" />
              <div>
                <strong className="block text-[13.5px] font-semibold">{t('onboarding.readOnly')}</strong>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{t('onboarding.readOnlyBody')}</span>
              </div>
            </div>
          </div>

          <section className="mt-8" aria-label={t('onboarding.howTitle')}>
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{t('onboarding.howTitle')}</h2>
            <ol className="mt-3 space-y-2.5">
              {([['onboarding.how1', 'onboarding.how1Body'], ['onboarding.how2', 'onboarding.how2Body'], ['onboarding.how3', 'onboarding.how3Body']] as const).map(([title, body], index) => (
                <li key={title} className="flex items-start gap-3.5 rounded-xl border border-border bg-card px-4 py-3.5">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand">{index + 1}</span>
                  <div>
                    <strong className="block text-[14.5px] font-semibold">{t(title)}</strong>
                    <span className="mt-0.5 block text-[13.5px] leading-relaxed text-muted-foreground">{t(body)}</span>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="onboarding-options mt-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => { void sample(); }}
              className="group flex w-full items-center gap-4 rounded-xl border border-brand-border bg-brand-soft/70 p-4 text-left transition-colors hover:bg-brand-soft disabled:opacity-50"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-sm">
                <Sparkles className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[15px] font-semibold text-foreground">{t('onboarding.trySample')}</strong>
                <span className="mt-0.5 block text-[13.5px] leading-relaxed text-muted-foreground">{t('onboarding.trySampleBody')}</span>
              </span>
              <ArrowRight className="size-5 shrink-0 text-brand transition-transform group-hover:translate-x-0.5" />
            </button>
          </section>
        </section>

        <Card className="onboarding-card p-5 sm:p-6">
          <header className="onboarding-panel-head mb-5">
            <h2 id="onboarding-form-title" className="text-[20px] font-semibold tracking-tight">{t('onboarding.createTitle')}</h2>
            <p className="mt-1 text-[14px] leading-relaxed text-muted-foreground">{t('onboarding.createSubtitle')}</p>
          </header>

          <form className="onboarding-form space-y-5" onSubmit={(event) => { event.preventDefault(); void create(false); }}>
            <fieldset className="kind-picker work-mode-picker">
              <legend className="text-[13px] font-medium text-muted-foreground">{t('onboarding.workModeTitle')}</legend>
              <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t('onboarding.workModeSubtitle')}</p>
              <div className="work-mode-cards mt-3 grid gap-2">
                {WORK_MODES.map((mode) => {
                  const active = workMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      className={cn(
                        'work-mode-card flex items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                        active ? 'is-active border-brand bg-brand-soft' : 'border-border bg-background/40 hover:border-input hover:bg-accent/50',
                      )}
                      aria-pressed={active}
                      onClick={() => chooseMode(mode)}
                    >
                      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border', active ? 'border-brand-border bg-card text-brand' : 'border-border bg-card text-muted-foreground')}>
                        {modeIcon(mode)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block text-[14px] font-semibold text-foreground">{t(`onboarding.workMode.${mode}` as TranslationKey)}</strong>
                        <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted-foreground">{t(`onboarding.workMode.${mode}Body` as TranslationKey)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <section className="work-setup rounded-xl border border-border bg-background/40 p-4" aria-labelledby="work-setup-title">
              <h3 id="work-setup-title" className="text-[14px] font-semibold">{t('onboarding.workSetupTitle')}</h3>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{t('onboarding.workSetupSubtitle')}</p>
              <div className="work-setup-list mt-3 space-y-2.5">
                {rows.map((row, index) => (
                  <div key={row.id} className="work-setup-row grid gap-2.5 rounded-lg border border-border bg-card p-3 sm:grid-cols-[1fr_1fr_140px_auto] sm:items-end">
                    <div className="grid gap-1.5">
                      <Label htmlFor={`setup-client-${row.id}`} className="text-[12px]">{workMode === 'outsourcing' ? t('onboarding.workSetupClient') : t('work.clientOptional')}</Label>
                      <Input
                        id={`setup-client-${row.id}`}
                        value={row.client}
                        placeholder={t('onboarding.clientPlaceholder')}
                        onChange={(event) => updateRow(row.id, { client: event.target.value })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={`setup-project-${row.id}`} className="text-[12px]">{t('onboarding.workSetupProject')}</Label>
                      <Input
                        id={`setup-project-${row.id}`}
                        value={row.project}
                        placeholder={t('onboarding.projectPlaceholder')}
                        onChange={(event) => updateRow(row.id, { project: event.target.value })}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={`setup-role-${row.id}`} className="text-[12px]">{t('onboarding.workSetupRole')}</Label>
                      <Select value={row.role || '__none__'} onValueChange={(value) => updateRow(row.id, { role: value === '__none__' ? '' : value })}>
                        <SelectTrigger id={`setup-role-${row.id}`} aria-label={t('onboarding.workSetupRole')} className="h-10">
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
                      size="iconSm"
                      className="justify-self-end text-muted-foreground hover:text-destructive sm:mb-1"
                      aria-label={`${t('onboarding.removeRow')} ${index + 1}`}
                      onClick={() => removeRow(row.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="work-setup-actions mt-3 flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={addRow}>
                  <Plus />
                  {t('onboarding.addProjectRow')}
                </Button>
              </div>
            </section>

            <div className="onboarding-grid grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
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
              <div className="grid gap-2">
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
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="onboarding-timezone">{t('onboarding.timezone')}</Label>
                <Input id="onboarding-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} />
              </div>
            </div>

            {providers.length > 0 && (
              <fieldset className="onboarding-providers">
                <legend className="text-[13px] font-medium text-muted-foreground">{t('onboarding.providersTitle')}</legend>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t('onboarding.providersNote')}</p>
                <div className="provider-picker-grid mt-3 grid gap-2 sm:grid-cols-2">
                  {providers.map((provider) => {
                    const active = selectedProviders.has(provider.id);
                    return (
                      <button
                        key={provider.id}
                        type="button"
                        className={cn(
                          'provider-picker-card flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors',
                          active ? 'is-active border-brand bg-brand-soft' : 'border-border bg-background/40 hover:border-input hover:bg-accent/50',
                        )}
                        aria-pressed={active}
                        onClick={() => toggleProvider(provider.id)}
                      >
                        <span className={`provider-icon flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card provider-icon-${provider.brandIconKey}`}>
                          <ProviderIcon providerId={provider.brandIconKey} size={18} />
                        </span>
                        <span className="provider-picker-copy min-w-0 flex-1">
                          <strong className="block truncate text-[13.5px] font-medium">{provider.label}</strong>
                          <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">
                            {provider.reader.status === 'detection-only' ? t('providers.detectionOnly') : t('providers.localReader')}
                            {' · '}
                            {provider.available ? t('providers.available') : t('providers.notFound')}
                          </span>
                        </span>
                        <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border', active ? 'border-brand bg-brand text-white' : 'border-input bg-card text-transparent')} aria-hidden="true">
                          <Check className="size-3.5" strokeWidth={3} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <Disclosure title={t('onboarding.defaults')} className="onboarding-advanced bg-background/50">
              <div className="onboarding-advanced-body space-y-4">
                <div className="onboarding-grid grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="onboarding-id">{t('onboarding.profileId')}</Label>
                    <Input id="onboarding-id" value={id} onChange={(event) => setId(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="onboarding-client">{t('onboarding.clientBoundary')}</Label>
                    <Input id="onboarding-client" placeholder={t('onboarding.clientBoundaryPlaceholder')} value={clientBoundary} onChange={(event) => setClientBoundary(event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="onboarding-root">{t('onboarding.root')}</Label>
                    <Input id="onboarding-root" placeholder={t('onboarding.rootPlaceholder')} value={root} onChange={(event) => setRoot(event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="onboarding-holidays">{t('onboarding.holidays')}</Label>
                    <Input id="onboarding-holidays" placeholder={t('onboarding.holidaysPlaceholder')} value={holidays} onChange={(event) => setHolidays(event.target.value)} />
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor="onboarding-exclusions">{t('onboarding.exclusions')}</Label>
                    <Input id="onboarding-exclusions" placeholder={t('onboarding.exclusionsPlaceholder')} value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
                  </div>
                </div>
                <fieldset className="days-picker">
                  <legend className="mb-2 text-[13px] font-medium text-muted-foreground">{t('onboarding.workingDays')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {DAYS.map(([value, label]) => (
                      <label key={value} className="inline-check flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[13.5px] text-secondary-foreground">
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
                  <Label htmlFor="onboarding-nodiacritics" className="cursor-pointer text-[13.5px] font-normal text-secondary-foreground">{t('onboarding.noDiacritics')}</Label>
                </div>
              </div>
            </Disclosure>

            <div className="form-actions flex flex-col gap-2.5 pt-1">
              <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
                <Check />
                {t('onboarding.createButton')}
              </Button>
              <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => { void create(true); }}>
                {t('onboarding.skipSetup')}
              </Button>
              <span className="micro-copy flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground">
                <Globe2 className="mt-0.5 size-4 shrink-0" />
                {t('onboarding.createNote')}
              </span>
            </div>
          </form>
        </Card>
      </main>
    </div>
  );
}
