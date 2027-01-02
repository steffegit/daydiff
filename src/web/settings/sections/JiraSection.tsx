import { Check, CircleCheck, FilePlus2, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { JiraDelivery, JiraDeliveryState } from '../../../contracts.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { useI18n, type TranslationKey } from '../../i18n.js';
import { formatCompactDuration, formatDateLabel, formatLocalTime } from '../../time.js';
import { SectionHeader, SettingsGroup, SubHeading } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

const GROUPS: Array<{ key: TranslationKey; states: JiraDeliveryState[] }> = [
  { key: 'settings.jira.needsApproval', states: ['DRAFT'] },
  { key: 'settings.jira.waiting', states: ['APPROVED', 'SENDING', 'UNKNOWN'] },
  { key: 'settings.jira.logged', states: ['SUBMITTED'] },
];
const CLOSED: JiraDeliveryState[] = ['REJECTED', 'SUPERSEDED', 'FAILED'];

function localDay(instant: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

export function JiraSection({ state, locale, onError, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const [deliveries, setDeliveries] = useState<JiraDelivery[]>([]);
  const [busy, setBusy] = useState(false);
  const profileId = state.profile.id;
  const timezone = state.profile.timezone;
  const day = localDay(state.window.start, timezone);

  const load = async (): Promise<void> => {
    try {
      const result = await api<{ deliveries: JiraDelivery[] }>(`/api/jira/deliveries?profileId=${encodeURIComponent(profileId)}`);
      setDeliveries(result.deliveries);
    } catch (error) { onError(error instanceof Error ? error.message : t('settings.jira.loadFailed')); }
  };

  useEffect(() => { void load(); }, [profileId]);

  const act = async (path: string, body: Record<string, unknown>, success: (result: Record<string, unknown>) => string): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<Record<string, unknown>>(path, { method: 'POST', body: { profileId, ...body } });
      await load();
      onToast(success(result));
    } catch (error) { onError(error instanceof Error ? error.message : t('settings.jira.failed')); }
    finally { setBusy(false); }
  };

  const grouped = useMemo(() => GROUPS.map((group) => ({ ...group, items: deliveries.filter((item) => group.states.includes(item.state)) })), [deliveries]);
  const closed = deliveries.filter((item) => CLOSED.includes(item.state));

  const row = (delivery: JiraDelivery) => (
    <div key={delivery.id} className={`jira-delivery-row jira-state-${delivery.state.toLowerCase()} flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3`}>
      <div className="min-w-[220px] flex-1">
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] bg-accent px-1.5 font-mono text-[11.5px] leading-5 text-secondary-foreground">{delivery.issueKey}</span>
          <span className="truncate font-medium">{delivery.description}</span>
        </div>
        <div className="mt-1 text-[12px] text-muted-foreground tabular">
          {formatDateLabel(delivery.workDate, locale)}
          {' · '}
          {delivery.startedAt ? formatLocalTime(delivery.startedAt, timezone, locale) : t('settings.jira.noStart')}
          {' · '}
          {formatCompactDuration(delivery.durationSeconds)}
          {delivery.remoteId && <> · {t('settings.jira.worklogId', { id: delivery.remoteId })}</>}
          {CLOSED.includes(delivery.state) && <> · {t(`settings.jira.state.${delivery.state}` as TranslationKey)}</>}
        </div>
        {delivery.lastError && delivery.state === 'DRAFT' && <p className="mt-1 text-[12px] text-warning">{delivery.lastError}</p>}
      </div>
      <div className="jira-actions flex items-center gap-1.5">
        {delivery.state === 'DRAFT' && (
          <Button variant="primary" size="sm" disabled={busy} onClick={() => { void act('/api/jira/approve', { deliveryId: delivery.id }, () => t('settings.jira.approved')); }}>
            <Check />
            {t('settings.jira.approve')}
          </Button>
        )}
        {(delivery.state === 'APPROVED' || delivery.state === 'SENDING' || delivery.state === 'UNKNOWN') && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => { void act('/api/jira/mark-logged', { deliveryId: delivery.id }, () => t('settings.jira.markedLogged')); }}>
            <CircleCheck />
            {t('settings.jira.markLogged')}
          </Button>
        )}
        {(delivery.state === 'DRAFT' || delivery.state === 'APPROVED') && (
          <Button variant="ghost" size="sm" aria-label={t('settings.jira.discard')} title={t('settings.jira.discard')} disabled={busy} onClick={() => { void act('/api/jira/discard', { deliveryId: delivery.id }, () => t('settings.jira.discarded')); }}>
            <Trash2 />
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-8">
      <SectionHeader
        title={t('settings.jira.title')}
        subtitle={t('settings.jira.subtitle')}
        action={(
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => { void act('/api/jira/proposals', { selectionId: state.selection.id, locale }, (result) => t('settings.jira.prepared', { count: (result.deliveries as unknown[] | undefined)?.length ?? 0 })); }}
          >
            <FilePlus2 />
            {t('settings.jira.prepare', { date: formatDateLabel(day, locale) })}
          </Button>
        )}
      />

      <section>
        <SubHeading>{t('settings.jira.howTitle')}</SubHeading>
        <ol className="jira-steps list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-secondary-foreground marker:text-faint">
          <li>{t('settings.jira.step1')}</li>
          <li>{t('settings.jira.step2')}</li>
          <li>{t('settings.jira.step3')}</li>
        </ol>
        <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
          {t('settings.jira.mcpHint', { command: 'daydiff mcp' })}
        </p>
      </section>

      {deliveries.length === 0 && <p className="text-[13px] text-muted-foreground">{t('settings.jira.empty')}</p>}

      {grouped.filter((group) => group.items.length > 0).map((group) => (
        <section key={group.key} className="jira-group">
          <SubHeading>{t(group.key)} <span className="ml-1 font-normal text-faint tabular">{group.items.length}</span></SubHeading>
          <SettingsGroup className="jira-delivery-list">{group.items.map(row)}</SettingsGroup>
        </section>
      ))}

      {closed.length > 0 && (
        <Disclosure title={`${t('settings.jira.closed')} · ${closed.length}`} className="border-0" summaryClassName="px-0 py-1 text-[12.5px] text-muted-foreground" contentClassName="px-0 pt-2">
          <SettingsGroup>{closed.map(row)}</SettingsGroup>
        </Disclosure>
      )}
    </div>
  );
}
