import { ArrowRight, Check, Globe2, Lock, Moon, ShieldCheck, Sparkles, Sun, UserRound } from 'lucide-react';
import { useState } from 'react';
import type { ProfileKind } from '../contracts.js';
import { api } from './api.js';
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
import { LOCALES, useI18n } from './i18n.js';
import { LogoMark } from './Icons.js';
import type { Theme } from './theme.js';

interface Props {
  onReady: (profileId: string, date?: string) => Promise<void>;
  onError: (message: string) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const DAYS = [[1, 'day.mon'], [2, 'day.tue'], [3, 'day.wed'], [4, 'day.thu'], [5, 'day.fri'], [6, 'day.sat'], [0, 'day.sun']] as const;

export function Onboarding({ onReady, onError, theme, setTheme }: Props) {
  const { t, locale, setLocale } = useI18n();
  const [kind, setKind] = useState<ProfileKind>('work');
  const [name, setName] = useState(t('onboarding.defaultName'));
  const [id, setId] = useState('work');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Bucharest');
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [holidays, setHolidays] = useState('');
  const [clientBoundary, setClientBoundary] = useState('');
  const [root, setRoot] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [noDiacritics, setNoDiacritics] = useState(false);
  const [busy, setBusy] = useState(false);

  const create = async (): Promise<void> => {
    if (!name.trim() || !id.trim()) { onError(t('error.profileRequired')); return; }
    setBusy(true);
    try {
      await api('/api/profiles', {
        method: 'POST', body: {
          id: id.trim(), name: name.trim(), kind, locale, timezone, workingDays,
          holidays: holidays.split(',').map((value) => value.trim()).filter(Boolean),
          clientBoundary: clientBoundary.trim() || null,
          authorizedRoots: root.trim() ? [root.trim()] : [],
          exclusions: exclusions.split(',').map((value) => value.trim()).filter(Boolean), noDiacritics,
        },
      });
      await onReady(id.trim());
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

          <form className="onboarding-form space-y-4" onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <fieldset className="kind-picker">
              <legend className="mb-2 text-[13px] font-medium text-muted-foreground">{t('onboarding.profileType')}</legend>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-muted/50 p-1.5">
                {(['work', 'client', 'personal'] as ProfileKind[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={cn(
                      'kind-option rounded-lg px-3 py-2 text-[14px] font-medium transition-colors',
                      kind === value ? 'is-active bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                    )}
                    aria-pressed={kind === value}
                    onClick={() => setKind(value)}
                  >
                    {t(value === 'work' ? 'onboarding.kind.work' : value === 'client' ? 'onboarding.kind.client' : 'onboarding.kind.personal')}
                  </button>
                ))}
              </div>
            </fieldset>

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
              <div className="grid gap-2">
                <Label htmlFor="onboarding-timezone">{t('onboarding.timezone')}</Label>
                <Input id="onboarding-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} />
              </div>
            </div>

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
                  <div className="grid gap-2">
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
