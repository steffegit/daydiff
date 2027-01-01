import { useI18n } from '../../i18n.js';
import { SectionHeader } from '../SectionHeader.js';
import { ProvidersSettings } from '../ProvidersSettings.js';
import type { SettingsSectionProps } from '../types.js';

/**
 * Providers settings section host. `ProvidersSettings` contains the provider
 * catalog, consent/import flow and review exclusions. Other modules can extend
 * the registry via `registerSettingsSection` in `../registry.tsx`.
 */
export function ProvidersSection({ state, settings, onChanged, onError, onToast, onNavigateSection }: SettingsSectionProps) {
  const { t } = useI18n();
  const entries = Object.entries(settings.providerDefaults);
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
      <section className="rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('settings.providers.defaults')}</h3>
        {entries.length === 0
          ? <p className="mt-2 text-[13.5px] text-muted-foreground">{t('settings.providers.noDefaults')}</p>
          : (
            <dl className="mt-3 space-y-2 text-[13.5px]">
              {entries.map(([key, value]) => (
                <div key={key} className="flex flex-wrap items-center gap-2">
                  <dt className="font-medium text-secondary-foreground">{key}</dt>
                  <dd className="font-mono text-[12.5px] text-muted-foreground">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
                </div>
              ))}
            </dl>
          )}
      </section>
    </div>
  );
}
