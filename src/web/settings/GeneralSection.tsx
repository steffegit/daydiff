import { useMemo, useState } from 'react';
import type { Locale, ThemePreference } from '../../contracts.js';
import { LOCALES, useI18n } from '../i18n.js';
import { timezoneOptions } from './settingsLogic.js';
import { SettingsCard } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: 'settings.general.theme.dark' | 'settings.general.theme.light' | 'settings.general.theme.system'; hint: 'settings.general.theme.darkHint' | 'settings.general.theme.lightHint' | 'settings.general.theme.systemHint' }> = [
  { value: 'dark', label: 'settings.general.theme.dark', hint: 'settings.general.theme.darkHint' },
  { value: 'light', label: 'settings.general.theme.light', hint: 'settings.general.theme.lightHint' },
  { value: 'system', label: 'settings.general.theme.system', hint: 'settings.general.theme.systemHint' },
];

export function GeneralSection({
  state, theme, onLocaleChange, onThemeChange, onTimezoneChange, onError,
}: SettingsSectionProps) {
  const { t, locale } = useI18n();
  const [timezoneBusy, setTimezoneBusy] = useState(false);
  const zones = useMemo(() => timezoneOptions(state.profile.timezone), [state.profile.timezone]);
  const currentTheme = theme;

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
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.general.intro')}</p>

      <SettingsCard>
        <fieldset className="settings-fieldset">
          <legend>{t('settings.general.theme')}</legend>
          <p className="settings-field-hint">{t('settings.general.themeHint')}</p>
          <div className="settings-choice-grid">
            {THEME_OPTIONS.map((option) => (
              <label key={option.value} className={`settings-choice ${currentTheme === option.value ? 'is-selected' : ''}`}>
                <input
                  type="radio"
                  name="daydiff-settings-theme"
                  value={option.value}
                  checked={currentTheme === option.value}
                  onChange={() => onThemeChange(option.value)}
                />
                <span className="settings-choice-copy">
                  <strong>{t(option.label)}</strong>
                  <span>{t(option.hint)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </SettingsCard>

      <div className="settings-grid-2">
        <SettingsCard>
          <label className="settings-field">
            <span className="settings-field-label">{t('settings.general.language')}</span>
            <select
              value={locale}
              onChange={(event) => onLocaleChange(event.target.value as Locale)}
            >
              {LOCALES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <span className="settings-field-hint">{t('settings.general.languageHint')}</span>
          </label>
        </SettingsCard>

        <SettingsCard>
          <label className="settings-field">
            <span className="settings-field-label">{t('settings.general.timezone')}</span>
            <select
              value={state.profile.timezone}
              disabled={timezoneBusy}
              onChange={(event) => { void changeTimezone(event.target.value); }}
            >
              {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
            <span className="settings-field-hint">{t('settings.general.timezoneHint')}</span>
          </label>
        </SettingsCard>
      </div>

      <p className="settings-muted">{t('settings.general.profileScope', { name: state.profile.name })}</p>
    </div>
  );
}
