import { Monitor, Moon, Sun } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AppPreferences, ProfileKind, ThemePreference } from '../../../contracts.js';
import { Input } from '../../components/ui/input.js';
import { LanguageSelect } from '../../components/ui/language-select.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select.js';
import { Switch } from '../../components/ui/switch.js';
import { formatCompactDuration } from '../../time.js';
import { cn } from '../../components/ui/utils.js';
import { useI18n } from '../../i18n.js';
import { SectionHeader, SettingsGroup, SettingsRow, SubHeading } from '../SectionHeader.js';
import { AiGroup } from './AiGroup.js';
import { RulesGroup } from './RulesGroup.js';
import { timezoneOptions } from '../settingsLogic.js';
import type { SettingsSectionProps } from '../types.js';

const USUAL_DAY_MINUTES = [360, 420, 450, 480, 510, 540, 600];

/** A text preference that saves when the field loses focus or Enter is pressed. */
function PreferenceInput({ id, label, value, type = 'text', placeholder, onSave }: {
  id: string; label: string; value: string; type?: string; placeholder?: string; onSave: (value: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(value);
  const save = (): void => {
    if (draft.trim() === value) return;
    void onSave(draft).then((saved) => { if (!saved) setDraft(value); });
  };
  return (
    <Input
      id={id} type={type} aria-label={label} placeholder={placeholder} className="w-[240px]" value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); save(); } }}
    />
  );
}

export function GeneralSection({
  state, profiles, profileId, onProfileChange, setLocale, theme, setTheme, onTimezoneChange, onError, settings, updateSettings,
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

  const savePreference = async (patch: Partial<AppPreferences>): Promise<boolean> => {
    try { await updateSettings({ preferences: patch }); return true; }
    catch (error) { onError(error instanceof Error ? error.message : t('settings.saveError')); return false; }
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
        <SubHeading hint={t('settings.day.hint')}>{t('settings.day.title')}</SubHeading>
        <SettingsGroup>
          <SettingsRow title={t('settings.day.usual')} hint={t('settings.day.usualHint')} htmlFor="settings-usual-day">
            <Select value={String(settings.preferences.usualDayMinutes)} onValueChange={(value) => { void savePreference({ usualDayMinutes: Number(value) }); }}>
              <SelectTrigger id="settings-usual-day" aria-label={t('settings.day.usual')} className="w-[120px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {USUAL_DAY_MINUTES.map((minutes) => <SelectItem key={minutes} value={String(minutes)}>{formatCompactDuration(minutes * 60)}</SelectItem>)}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow title={t('settings.day.finance')} hint={t('settings.day.financeHint')} htmlFor="settings-finance">
            <Switch id="settings-finance" checked={settings.preferences.financeEnabled} onCheckedChange={(value) => { void savePreference({ financeEnabled: value }); }} />
          </SettingsRow>
          <SettingsRow title={t('settings.day.shortcuts')} hint={t('settings.day.shortcutsHint')} htmlFor="settings-shortcuts">
            <Switch id="settings-shortcuts" checked={settings.preferences.shortcutsEnabled} onCheckedChange={(value) => { void savePreference({ shortcutsEnabled: value }); }} />
          </SettingsRow>
        </SettingsGroup>
      </section>

      <AiGroup preferences={settings.preferences} savePreference={savePreference} />

      <RulesGroup profileId={profileId} onError={onError} />

      <section>
        <SubHeading hint={t('settings.trackers.hint')}>{t('settings.trackers.title')}</SubHeading>
        <SettingsGroup>
          <SettingsRow title={t('settings.trackers.name')} hint={t('settings.trackers.nameHint')} htmlFor="settings-timesheet-name">
            <PreferenceInput
              id="settings-timesheet-name" label={t('settings.trackers.name')} value={settings.preferences.timesheetName}
              onSave={(value) => savePreference({ timesheetName: value })}
            />
          </SettingsRow>
          <SettingsRow title={t('settings.trackers.email')} hint={t('settings.trackers.emailHint')} htmlFor="settings-timesheet-email">
            <PreferenceInput
              id="settings-timesheet-email" type="email" label={t('settings.trackers.email')} value={settings.preferences.timesheetEmail}
              placeholder="you@company.com" onSave={(value) => savePreference({ timesheetEmail: value })}
            />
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
