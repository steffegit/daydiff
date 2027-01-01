import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ProfileKind, ThemePreference } from '../../../contracts.js';
import { LanguageSelect } from '../../components/ui/language-select.js';
import { Label } from '../../components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select.js';
import { cn } from '../../components/ui/utils.js';
import { useI18n } from '../../i18n.js';
import { SectionHeader } from '../SectionHeader.js';
import { timezoneOptions } from '../settingsLogic.js';
import type { SettingsSectionProps } from '../types.js';

export function GeneralSection({
  state, profiles, profileId, onProfileChange, setLocale, theme, setTheme, onTimezoneChange, onError,
}: SettingsSectionProps) {
  const { t } = useI18n();
  const [timezoneBusy, setTimezoneBusy] = useState(false);
  const zones = useMemo(() => timezoneOptions(state.profile.timezone), [state.profile.timezone]);
  const kindLabel = (kind: ProfileKind): string => t(kind === 'work' ? 'onboarding.kind.work' : kind === 'client' ? 'onboarding.kind.client' : 'onboarding.kind.personal');

  const changeTimezone = async (next: string): Promise<void> => {
    if (!next || next === state.profile.timezone) return;
    setTimezoneBusy(true);
    try {
      await onTimezoneChange(next);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.saveError'));
    } finally {
      setTimezoneBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.general.title')} subtitle={t('settings.general.subtitle')} />

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('settings.language')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('settings.languageHint')}</p>
        <div className="mt-3">
          <LanguageSelect onLocaleChange={setLocale} triggerClassName="h-11 w-[220px] text-[15px]" testId="settings-language-select" />
        </div>
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('settings.general.timezone')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('settings.general.timezoneHint')}</p>
        <div className="mt-3 max-w-sm">
          <Select value={state.profile.timezone} disabled={timezoneBusy} onValueChange={(value) => { void changeTimezone(value); }}>
            <SelectTrigger id="settings-timezone" aria-label={t('settings.general.timezone')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {zones.map((zone) => <SelectItem key={zone} value={zone}>{zone}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('settings.appearance')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('settings.appearanceHint')}</p>
        <div className="mt-4 grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
          {(['dark', 'light', 'system'] as const).map((mode) => {
            const active = theme === mode;
            const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;
            const label = mode === 'dark' ? t('settings.general.theme.dark') : mode === 'light' ? t('settings.general.theme.light') : t('settings.general.theme.system');
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => setTheme(mode as ThemePreference)}
                className={cn(
                  'relative flex items-center gap-3 rounded-xl border p-4 text-left transition-colors',
                  active ? 'border-brand bg-brand-soft' : 'border-border bg-card hover:border-input hover:bg-accent',
                )}
              >
                <span className={cn(
                  'flex size-10 shrink-0 items-center justify-center rounded-lg border',
                  mode === 'dark' ? 'border-[#2b3040] bg-[#0e1014] text-[#9db4ff]' : mode === 'light' ? 'border-[#e4e7ec] bg-white text-[#2563eb]' : 'border-border bg-muted text-muted-foreground',
                )}>
                  <Icon className="size-5" />
                </span>
                <span className="text-[14.5px] font-medium">{label}</span>
                {active && (
                  <span className="ml-auto flex size-5 items-center justify-center rounded-full bg-brand text-white">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('settings.profile')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('settings.profileHint')}</p>
        {profiles.length > 1 && (
          <div className="mt-4 grid max-w-sm gap-2">
            <Label htmlFor="settings-profile-switch">{t('settings.currentProfile')}</Label>
            <Select value={profileId} onValueChange={onProfileChange}>
              <SelectTrigger id="settings-profile-switch" aria-label={t('settings.currentProfile')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {profiles.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id}>{profile.name} ({kindLabel(profile.kind)})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-card px-3.5 py-3">
            <dt className="text-[12.5px] text-muted-foreground">{t('settings.profileName')}</dt>
            <dd className="mt-0.5 font-medium text-foreground">{state.profile.name}</dd>
          </div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-3">
            <dt className="text-[12.5px] text-muted-foreground">{t('settings.profileKind')}</dt>
            <dd className="mt-0.5 font-medium text-foreground">{kindLabel(state.profile.kind)}</dd>
          </div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-3">
            <dt className="text-[12.5px] text-muted-foreground">{t('settings.profileTimezone')}</dt>
            <dd className="mt-0.5 font-medium text-foreground">{state.profile.timezone}</dd>
          </div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-3">
            <dt className="text-[12.5px] text-muted-foreground">{t('settings.profileId')}</dt>
            <dd className="mt-0.5 font-mono text-[13px] font-medium text-foreground">{state.profile.id}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
