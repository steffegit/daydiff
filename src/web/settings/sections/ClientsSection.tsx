import { Building2, CalendarDays, FolderOpen, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge } from '../../components/ui/badge.js';
import { Button } from '../../components/ui/button.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { useI18n, type TranslationKey } from '../../i18n.js';
import { WorkManagerContent } from '../../work/WorkManager.js';
import { SectionHeader, SubHeading } from '../SectionHeader.js';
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
    <div className="space-y-6">
      <SectionHeader title={t('settings.clients.title')} subtitle={t('settings.clients.subtitle')} />

      <WorkManagerContent state={state} onChanged={onChanged} onError={onError} onToast={onToast} />

      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-xl border border-border bg-background/40 p-4">
          <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
            <Building2 className="size-4" />
            {t('settings.clients.clientBoundary')}
          </div>
          <p className="mt-2 text-[15px] font-medium text-foreground">
            {state.profile.clientBoundary ?? t('settings.clients.noBoundary')}
          </p>
        </section>
        <section className="rounded-xl border border-border bg-background/40 p-4">
          <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
            <FolderOpen className="size-4" />
            {t('settings.clients.approvedRoots')}
          </div>
          {state.profile.authorizedRoots.length === 0
            ? <p className="mt-2 text-[15px] font-medium text-foreground">{t('settings.clients.rootsNone')}</p>
            : (
              <ul className="mt-2 space-y-1 text-[13.5px] text-secondary-foreground">
                {state.profile.authorizedRoots.map((root) => <li key={root} className="truncate font-mono text-[12.5px]">{root.split('/').filter(Boolean).pop() ?? root}</li>)}
              </ul>
            )}
        </section>
      </div>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <SubHeading>{t('settings.clients.workingDays')}</SubHeading>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map(([value, key]) => (
            <Badge key={value} variant={state.profile.workingDays.includes(value) ? 'brand' : 'neutral'}>{t(key)}</Badge>
          ))}
        </div>
        <p className="mt-4 flex items-center gap-2 text-[13.5px] text-muted-foreground">
          <CalendarDays className="size-4" />
          <span><strong className="font-medium text-secondary-foreground">{t('settings.clients.holidays')}:</strong>{' '}
          {state.profile.holidays.length > 0 ? state.profile.holidays.join(', ') : t('settings.clients.holidaysNone')}</span>
        </p>
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <SubHeading>{t('settings.clients.defaults')}</SubHeading>
        {clientDefaultEntries.length === 0
          ? <p className="mt-2 text-[13.5px] text-muted-foreground">{t('settings.clients.noDefaults')}</p>
          : (
            <dl className="mt-3 space-y-2 text-[13.5px]">
              {clientDefaultEntries.map(([key, value]) => (
                <div key={key} className="flex flex-wrap items-center gap-2">
                  <dt className="font-medium text-secondary-foreground">{key}</dt>
                  <dd className="font-mono text-[12.5px] text-muted-foreground">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
                </div>
              ))}
            </dl>
          )}
      </section>

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <div className="grid gap-2">
          <Label htmlFor="client-exclusions">{t('settings.clients.exclusions')}</Label>
          <Input id="client-exclusions" value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
          <p className="text-[13px] leading-relaxed text-muted-foreground">{t('settings.clients.exclusionsHint')}</p>
        </div>
        <Button variant="primary" className="mt-4" disabled={busy} onClick={() => { void saveExclusions(); }}>
          <Save />
          {t('settings.clients.saveExclusions')}
        </Button>
      </section>
    </div>
  );
}
