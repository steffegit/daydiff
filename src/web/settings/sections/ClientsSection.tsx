import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { useI18n, type TranslationKey } from '../../i18n.js';
import { WorkManagerContent } from '../../work/WorkManager.js';
import { SectionHeader, SettingsGroup, SettingsRow, SubHeading } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

const DAYS: Array<[number, TranslationKey]> = [
  [1, 'day.mon'], [2, 'day.tue'], [3, 'day.wed'], [4, 'day.thu'], [5, 'day.fri'], [6, 'day.sat'], [0, 'day.sun'],
];

export function ClientsSection({ state, settings, onChanged, onError, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const clientDefaultEntries = Object.entries(settings.clientDefaults);
  const [exclusions, setExclusions] = useState(state.profile.exclusions.join(', '));
  const [busy, setBusy] = useState(false);

  useEffect(() => { setExclusions(state.profile.exclusions.join(', ')); }, [state.profile.id, state.profile.exclusions]);

  const saveExclusions = async (): Promise<void> => {
    setBusy(true);
    try {
      const values = exclusions.split(',').map((value) => value.trim()).filter(Boolean);
      await api(`/api/profile/${encodeURIComponent(state.profile.id)}`, { method: 'PATCH', body: { exclusions: values } });
      await onChanged();
      onToast(t('settings.clients.saved'));
    } catch (error) { onError(error instanceof Error ? error.message : t('settings.clients.saved')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-7">
      <SectionHeader title={t('settings.clients.title')} subtitle={t('settings.clients.subtitle')} />

      <WorkManagerContent state={state} onChanged={onChanged} onError={onError} onToast={onToast} />

      <section>
        <SubHeading>{t('settings.clients.defaults')}</SubHeading>
        <SettingsGroup>
          <SettingsRow title={t('settings.clients.clientBoundary')}>
            <span className="text-secondary-foreground">{state.profile.clientBoundary ?? t('settings.clients.noBoundary')}</span>
          </SettingsRow>
          <SettingsRow title={t('settings.clients.approvedRoots')}>
            {state.profile.authorizedRoots.length === 0
              ? <span className="text-muted-foreground">{t('settings.clients.rootsNone')}</span>
              : (
                <ul className="text-right">
                  {state.profile.authorizedRoots.map((root) => <li key={root} className="font-mono text-[12px] text-secondary-foreground">{root.split('/').filter(Boolean).pop() ?? root}</li>)}
                </ul>
              )}
          </SettingsRow>
          <SettingsRow
            title={t('settings.clients.workingDays')}
            hint={`${t('settings.clients.holidays')}: ${state.profile.holidays.length > 0 ? state.profile.holidays.join(', ') : t('settings.clients.holidaysNone')}`}
          >
            <div className="flex gap-0.5">
              {DAYS.map(([value, key]) => (
                <span
                  key={value}
                  className={state.profile.workingDays.includes(value)
                    ? 'rounded-[4px] bg-accent px-1.5 py-0.5 text-[12px] text-foreground'
                    : 'rounded-[4px] px-1.5 py-0.5 text-[12px] text-faint'}
                >
                  {t(key)}
                </span>
              ))}
            </div>
          </SettingsRow>
          {clientDefaultEntries.length > 0 && (
            <dl className="grid grid-cols-[minmax(120px,max-content)_1fr] gap-x-6 gap-y-1.5 px-4 py-3">
              {clientDefaultEntries.map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="text-muted-foreground">{key}</dt>
                  <dd className="font-mono text-[12px] text-secondary-foreground">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {clientDefaultEntries.length === 0 && <p className="px-4 py-3 text-[12.5px] text-faint">{t('settings.clients.noDefaults')}</p>}
        </SettingsGroup>
      </section>

      <section>
        <SubHeading hint={t('settings.clients.exclusionsHint')}>{t('settings.clients.exclusions')}</SubHeading>
        <div className="flex flex-wrap items-center gap-2">
          <Input id="client-exclusions" aria-label={t('settings.clients.exclusions')} className="min-w-[240px] flex-1" value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
          <Button variant="secondary" disabled={busy} onClick={() => { void saveExclusions(); }}>
            <Save />
            {t('settings.clients.saveExclusions')}
          </Button>
        </div>
      </section>
    </div>
  );
}
