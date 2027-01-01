import { SCHEMA_VERSION } from '../../../contracts.js';
import { Button } from '../../components/ui/button.js';
import { Badge } from '../../components/ui/badge.js';
import { useI18n } from '../../i18n.js';
import { formatLocal } from '../../time.js';
import { SectionHeader, SubHeading } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

export function AdvancedSection({ state, settings, locale, theme, setTheme, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const sourceLabel = (value: string): string => t(`source.type.${value}` as 'source.type.text');
  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.advanced.title')} subtitle={t('settings.advanced.subtitle')} />

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <SubHeading>{t('settings.advanced.settingsJson')}</SubHeading>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t('settings.advanced.settingsJsonHint')}</p>
        <pre className="mt-3 overflow-x-auto rounded-lg border border-border bg-card p-3 font-mono text-[12px] leading-relaxed text-secondary-foreground">{JSON.stringify(settings, null, 2)}</pre>
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <SubHeading>{t('settings.advanced.appInfo')}</SubHeading>
        <dl className="grid gap-2.5 text-[13.5px] sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5"><dt className="text-[12px] text-muted-foreground">{t('settings.advanced.schema')}</dt><dd className="mt-0.5 font-mono text-[12.5px]">{SCHEMA_VERSION}</dd></div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5"><dt className="text-[12px] text-muted-foreground">{t('settings.profileId')}</dt><dd className="mt-0.5 font-mono text-[12.5px]">{state.profile.id}</dd></div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5"><dt className="text-[12px] text-muted-foreground">{t('settings.profileTimezone')}</dt><dd className="mt-0.5 font-mono text-[12.5px]">{state.profile.timezone}</dd></div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5"><dt className="text-[12px] text-muted-foreground">{t('settings.language')} / {t('settings.appearance')}</dt><dd className="mt-0.5 font-mono text-[12.5px]">{locale} · {theme}</dd></div>
        </dl>
        <Button variant="secondary" className="mt-4" onClick={() => { setTheme('dark'); onToast(t('settings.advanced.defaultsRestored')); }}>
          {t('settings.advanced.restoreDefaults')}
        </Button>
      </section>

      <section>
        <SubHeading>{t('settings.advanced.sourcesInfo')}</SubHeading>
        <div className="space-y-2.5">
          {state.sources.map((source) => (
            <div key={source.id} className="rounded-xl border border-border bg-background/40 p-4 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[14px] font-medium">{sourceLabel(source.type)}</strong>
                <Badge variant="outline" className="font-mono text-[11.5px]">{t('settings.advanced.parser')}: {source.parserVersion}</Badge>
              </div>
              <p className="mt-2 break-all font-mono text-[12px] text-muted-foreground">{source.locator}</p>
              <p className="mt-1.5 text-[12.5px] text-muted-foreground">
                {t('modal.source.parser', {
                  version: source.parserVersion,
                  records: source.coverage.records,
                  range: source.coverage.first
                    ? `${formatLocal(source.coverage.first, state.profile.timezone, locale)} → ${formatLocal(source.coverage.last ?? source.coverage.first, state.profile.timezone, locale)}`
                    : t('modal.source.nothing'),
                })}
              </p>
            </div>
          ))}
          {state.sources.length === 0 && <p className="text-[13.5px] text-muted-foreground">{t('modal.noSources')}</p>}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <SubHeading>{t('settings.advanced.shortcuts')}</SubHeading>
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">{t('settings.advanced.shortcutsBody')}</p>
      </section>
    </div>
  );
}
