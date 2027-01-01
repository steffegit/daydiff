import { useI18n } from '../../i18n.js';
import { SectionHeader } from '../SectionHeader.js';
import { ProvidersSettings } from '../ProvidersSettings.js';
import type { SettingsSectionProps } from '../types.js';

/**
 * Providers settings section host. `ProvidersSettings` contains the provider
 * catalog, consent/import flow and review exclusions. Other modules can extend
 * the registry via `registerSettingsSection` in `../registry.tsx`.
 */
export function ProvidersSection({ state, onChanged, onError, onToast, onNavigateSection }: SettingsSectionProps) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.providers.title')} subtitle={t('settings.providers.subtitle')} />
      <ProvidersSettings
        state={state}
        onChanged={onChanged}
        onOpenManualImport={onNavigateSection ? () => onNavigateSection('sources') : undefined}
        onError={onError}
        onToast={onToast}
      />
    </div>
  );
}
