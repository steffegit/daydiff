import type { ComponentType } from 'react';
import { useI18n } from '../i18n.js';
import type { SettingsSlotProps } from './slots.js';
import { SettingsCard, SettingsDefaultsView, SettingsNotice } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

export function ProvidersSection({
  settings, updateSettings, state, onError, onToast, Slot,
}: SettingsSectionProps & { Slot?: ComponentType<SettingsSlotProps> }) {
  const { t, locale } = useI18n();
  if (Slot) {
    return (
      <div className="settings-slot-host" data-settings-slot="providers">
        <Slot
          settings={settings}
          updateSettings={updateSettings}
          profile={state.profile}
          locale={locale}
          onToast={onToast}
          onError={onError}
        />
      </div>
    );
  }
  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.providers.intro')}</p>
      <SettingsNotice tone="info" title={t('settings.providers.slotTitle')}>
        {t('settings.providers.slotBody')}
      </SettingsNotice>
      <SettingsCard title={t('settings.providers.defaults')}>
        <SettingsDefaultsView value={settings.providerDefaults} empty={t('settings.providers.noDefaults')} />
      </SettingsCard>
    </div>
  );
}
