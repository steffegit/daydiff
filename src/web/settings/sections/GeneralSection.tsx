import { Monitor, Moon, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ProfileKind, ThemePreference } from '../../../contracts.js';
import { LanguageSelect } from '../../components/ui/language-select.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select.js';
import { cn } from '../../components/ui/utils.js';
import { useI18n } from '../../i18n.js';
import { SectionHeader, SettingsGroup, SettingsRow, SubHeading } from '../SectionHeader.js';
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
    <div className="space-y-7">
      <SectionHeader title={t('settings.general.title')} subtitle={t('settings.general.subtitle')} />

      <section>
        <SettingsGroup>
          <SettingsRow title={t('settings.appearance')} hint={t('settings.appearanceHint')}>
            <div className="theme-choice flex items-center gap-0.5 rounded-md bg-accent p-0.5" role="group" aria-label={t('settings.appearance')}>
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
                      'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-foreground',
                      active && 'bg-popover text-foreground shadow-[0_0_0_0.5px_var(--input),0_1px_2px_rgba(0,0,0,0.15)]',
                    )}
                  >
                    <Icon className="size-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>
          </SettingsRow>
          <SettingsRow title={t('settings.language')} hint={t('settings.languageHint')}>
            <LanguageSelect onLocaleChange={setLocale} triggerClassName="w-[180px]" testId="settings-language-select" />
          </SettingsRow>
          <SettingsRow title={t('settings.general.timezone')} hint={t('settings.general.timezoneHint')} htmlFor="settings-timezone">
            <Select value={state.profile.timezone} disabled={timezoneBusy} onValueChange={(value) => { void changeTimezone(value); }}>
              <SelectTrigger id="settings-timezone" aria-label={t('settings.general.timezone')} className="w-[220px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {zones.map((zone) => <SelectItem key={zone} value={zone}>{zone}</SelectItem>)}
              </SelectContent>
            </Select>
          </SettingsRow>
        </SettingsGroup>
      </section>

      <section>
        <SubHeading hint={t('settings.profileHint')}>{t('settings.profile')}</SubHeading>
        <SettingsGroup>
          {profiles.length > 1 && (
            <SettingsRow title={t('settings.currentProfile')} htmlFor="settings-profile-switch">
              <Select value={profileId} onValueChange={onProfileChange}>
                <SelectTrigger id="settings-profile-switch" aria-label={t('settings.currentProfile')} className="w-[220px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map((profile) => (
                    <SelectItem key={profile.id} value={profile.id}>{profile.name} ({kindLabel(profile.kind)})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsRow>
          )}
          <dl className="grid grid-cols-[minmax(120px,max-content)_1fr] gap-x-6 gap-y-2 px-4 py-3">
            <dt className="text-muted-foreground">{t('settings.profileName')}</dt>
            <dd className="font-medium">{state.profile.name}</dd>
            <dt className="text-muted-foreground">{t('settings.profileKind')}</dt>
            <dd>{kindLabel(state.profile.kind)}</dd>
            <dt className="text-muted-foreground">{t('settings.profileTimezone')}</dt>
            <dd>{state.profile.timezone}</dd>
            <dt className="text-muted-foreground">{t('settings.profileId')}</dt>
            <dd className="font-mono text-[12px]">{state.profile.id}</dd>
          </dl>
        </SettingsGroup>
      </section>
    </div>
  );
}
