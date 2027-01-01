import type { ComponentType } from 'react';
import { useI18n } from '../i18n.js';
import type { SettingsSlotProps } from './slots.js';
import { SettingsCard, SettingsDefaultsView, SettingsKeyValue, SettingsNotice } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

export function ClientsProjectsSection({
  settings, updateSettings, state, onError, onToast, Slot,
}: SettingsSectionProps & { Slot?: ComponentType<SettingsSlotProps> }) {
  const { t, locale } = useI18n();
  if (Slot) {
    return (
      <div className="settings-slot-host" data-settings-slot="clientsAndProjects">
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
  const kind = t(state.profile.kind === 'work' ? 'onboarding.kind.work' : state.profile.kind === 'client' ? 'onboarding.kind.client' : 'onboarding.kind.personal');
  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.clients.intro')}</p>
      <SettingsNotice tone="info" title={t('settings.clients.slotTitle')}>
        {t('settings.clients.slotBody')}
      </SettingsNotice>
      <SettingsCard title={t('settings.clients.profile')}>
        <div className="settings-kv-grid">
          <SettingsKeyValue label={t('settings.clients.profile')} value={state.profile.name} />
          <SettingsKeyValue label={t('settings.clients.kind')} value={kind} />
          <SettingsKeyValue label={t('settings.clients.boundary')} value={state.profile.clientBoundary ?? t('settings.clients.noBoundary')} />
          <SettingsKeyValue label={t('settings.clients.roots')} value={state.profile.authorizedRoots.length} />
          <SettingsKeyValue label={t('settings.clients.exclusions')} value={state.profile.exclusions.length} />
        </div>
      </SettingsCard>
      <SettingsCard title={t('settings.clients.defaults')}>
        <SettingsDefaultsView value={settings.clientDefaults} empty={t('settings.clients.noDefaults')} />
      </SettingsCard>
    </div>
  );
}
