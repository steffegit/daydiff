import { Plug } from 'lucide-react';
import { useI18n } from '../../i18n.js';
import { SectionHeader } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

/**
 * Providers section host. Other workspace modules can replace this component or
 * register their own section in `../registry.tsx` via `registerSettingsSection`.
 */
export function ProvidersSection(_props: SettingsSectionProps) {
  const { t } = useI18n();
  return (
    <div>
      <SectionHeader title={t('settings.providers.title')} subtitle={t('settings.providers.subtitle')} />
      <div className="rounded-xl border border-dashed border-input bg-background/40 px-6 py-12 text-center">
        <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
          <Plug className="size-5" />
        </span>
        <strong className="block text-[15px] font-semibold text-foreground">{t('settings.providers.emptyTitle')}</strong>
        <p className="mx-auto mt-1.5 max-w-md text-[14px] leading-relaxed text-muted-foreground">{t('settings.providers.emptyBody')}</p>
      </div>
    </div>
  );
}
