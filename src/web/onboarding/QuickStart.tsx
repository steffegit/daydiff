import { ChevronDown, Clock, Loader2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DaySummaryResponse, DetectedSession, ProviderId, QuickSetupResult, SetupDetection, SetupSessionsResponse } from '../../contracts.js';
import { api } from '../api.js';
import { Button } from '../components/ui/button.js';
import { Checkbox } from '../components/ui/checkbox.js';
import { Input } from '../components/ui/input.js';
import { Switch } from '../components/ui/switch.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { LogoMark } from '../Icons.js';
import { ProviderIcon } from '../ProviderIcons.js';

interface Props {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onReady: (profileId: string, date?: string) => Promise<void>;
  onError: (message: string) => void;
  onManual: () => void;
  onSample: () => void;
}

/**
 * First run with no questions: what Daydiff found on this computer, the system timezone, and two
 * optional features that stay off unless switched on.
 */
export function QuickStart({ busy, setBusy, onReady, onError, onManual, onSample }: Props) {
  const { t, locale } = useI18n();
  const [detection, setDetection] = useState<SetupDetection | null>(null);
  const [selected, setSelected] = useState<Set<ProviderId>>(new Set());
  const [timezone, setTimezone] = useState('');
  const [editingZone, setEditingZone] = useState(false);
  const [suggestions, setSuggestions] = useState(false);
  const [finance, setFinance] = useState(false);
  const [openList, setOpenList] = useState<ProviderId | null>(null);
  const [lists, setLists] = useState<Partial<Record<ProviderId, SetupSessionsResponse | 'loading' | 'error'>>>({});

  useEffect(() => {
    let cancelled = false;
    void api<SetupDetection>('/api/setup/detect')
      .then((result) => {
        if (cancelled) return;
        setDetection(result);
        setTimezone(result.timezone);
        setSelected(new Set(result.providers.map((provider) => provider.id)));
      })
      .catch(() => {
        if (cancelled) return;
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        setDetection({ timezone: zone, providers: [] });
        setTimezone(zone);
      });
    return () => { cancelled = true; };
  }, []);

  const toggle = (providerId: ProviderId, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(providerId); else next.delete(providerId);
      return next;
    });
  };

  const showSessions = (providerId: ProviderId): void => {
    setOpenList((current) => (current === providerId ? null : providerId));
    if (lists[providerId] && lists[providerId] !== 'error') return;
    setLists((current) => ({ ...current, [providerId]: 'loading' }));
    void api<SetupSessionsResponse>(`/api/setup/sessions?providerId=${encodeURIComponent(providerId)}`)
      .then((result) => setLists((current) => ({ ...current, [providerId]: result })))
      .catch(() => setLists((current) => ({ ...current, [providerId]: 'error' })));
  };

  const start = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<QuickSetupResult>('/api/setup/quick', {
        method: 'POST',
        body: { timezone: timezone.trim(), locale, providerIds: [...selected], financeEnabled: finance, suggestionsEnabled: suggestions },
      });
      const failed = result.imported.find((item) => item.error);
      if (failed?.error) onError(failed.error);
      // Open the latest day with work on it, so the first screen is never an empty yesterday.
      let latest: string | undefined;
      try {
        const days = await api<DaySummaryResponse>(`/api/days?profileId=${encodeURIComponent(result.profileId)}`);
        latest = days.days.filter((day) => day.evidenceCount > 0 && day.date <= days.today).map((day) => day.date).sort().at(-1);
      } catch { /* the default day is fine */ }
      await onReady(result.profileId, latest);
    } catch (error) { onError(error instanceof Error ? error.message : t('error.profileCreate')); }
    finally { setBusy(false); }
  };

  const providers = detection?.providers ?? [];
  const found = providers.length > 0;

  return (
    <section className="quick-start animate-rise mx-auto w-full max-w-[540px]" aria-labelledby="quick-start-title" aria-busy={!detection}>
      <LogoMark className="size-7 text-foreground" />
      <h1 id="quick-start-title" className="mt-4 text-balance text-[22px] font-semibold leading-[1.25] tracking-[-0.01em]">
        {found ? t('setup.foundTitle') : t('setup.emptyTitle')}
      </h1>
      <p className="mt-1.5 text-pretty text-[13.5px] leading-5 text-muted-foreground">
        {found ? t('setup.foundBody') : t('setup.emptyBody')}
      </p>

      {detection && found && (
        <div className="setup-found mt-5 overflow-hidden rounded-[10px] border border-border bg-card">
          {providers.map((provider, index) => {
            const checked = selected.has(provider.id);
            const inputId = `setup-provider-${provider.id}`;
            const listId = `setup-sessions-${provider.id}`;
            const list = lists[provider.id];
            const open = openList === provider.id;
            const count = typeof list === 'object' ? list.total : provider.sessionsLastWeek;
            return (
              <div key={provider.id} className="setup-source-group border-t border-border first:border-t-0">
                <div
                  style={{ animationDelay: `${index * 45}ms` }}
                  className={cn(
                    'setup-source animate-rise grid grid-cols-[16px_20px_minmax(0,1fr)_auto] items-center gap-2.5 px-3.5 py-[7px] transition-colors hover:bg-accent/50',
                    !checked && 'text-muted-foreground',
                  )}
                >
                  <Checkbox id={inputId} checked={checked} onCheckedChange={(value) => toggle(provider.id, value === true)} aria-label={t('setup.useSource', { name: provider.label })} />
                  <label htmlFor={inputId} className="contents cursor-pointer">
                    <span className={`provider-icon flex size-5 items-center justify-center provider-icon-${provider.brandIconKey}`}>
                      <ProviderIcon providerId={provider.brandIconKey} size={16} />
                    </span>
                    <span className="truncate py-1 font-medium">{provider.label}</span>
                  </label>
                  <button
                    type="button"
                    className="setup-sessions-toggle -mr-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12.5px] tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    aria-expanded={open}
                    aria-controls={listId}
                    disabled={count === 0}
                    onClick={() => showSessions(provider.id)}
                  >
                    {count === 1 ? t('setup.sessionsOne') : t('setup.sessionsMany', { count })}
                    {count > 0 && <ChevronDown className={cn('size-3.5 transition-transform duration-150', open && 'rotate-180')} aria-hidden="true" />}
                  </button>
                </div>
                {open && (
                  <div id={listId} className="setup-sessions animate-expand border-t border-border bg-muted/40">
                    <SessionList list={list} timezone={timezone} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {detection && (
        <div className="setup-timezone mt-3 flex min-h-7 items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Clock className="size-3.5 shrink-0" />
          {editingZone ? (
            <Input
              autoFocus
              aria-label={t('onboarding.timezone')}
              className="h-7 max-w-[240px]"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              onBlur={() => setEditingZone(false)}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === 'Escape') setEditingZone(false); }}
            />
          ) : (
            <>
              <span>{t('setup.timezone', { zone: timezone })}</span>
              <button type="button" className="underline decoration-input underline-offset-2 hover:text-foreground" onClick={() => setEditingZone(true)}>
                {t('setup.change')}
              </button>
            </>
          )}
        </div>
      )}

      <h2 className="mt-6 text-[12.5px] font-normal text-faint">{t('setup.optional')}</h2>
      <div className="setup-options">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b border-border py-3">
          <div>
            <label htmlFor="setup-suggestions" className="cursor-pointer font-medium">{t('setup.suggestions')}</label>
            <p className="mt-0.5 text-[12.5px] leading-[18px] text-muted-foreground">{t('setup.suggestionsBody')}</p>
          </div>
          <Switch id="setup-suggestions" checked={suggestions} onCheckedChange={setSuggestions} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b border-border py-3">
          <div>
            <label htmlFor="setup-finance" className="cursor-pointer font-medium">{t('setup.finance')}</label>
            <p className="mt-0.5 text-[12.5px] leading-[18px] text-muted-foreground">{t('setup.financeBody')}</p>
          </div>
          <Switch id="setup-finance" checked={finance} onCheckedChange={setFinance} />
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="lg" className="setup-start" disabled={busy || !detection} onClick={() => { void start(); }}>
          {found && selected.size > 0 ? t('setup.start') : t('setup.startEmpty')}
        </Button>
        <span className="text-[12px] text-faint">{t('setup.later')}</span>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4 text-[12.5px]">
        <button type="button" className="setup-manual text-muted-foreground hover:text-foreground" disabled={busy} onClick={onManual}>
          {t('setup.manual')}
        </button>
        <button type="button" className="setup-sample inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground" disabled={busy} onClick={onSample}>
          <Sparkles className="size-3.5 text-brand" />
          {t('onboarding.trySample')}
        </button>
      </div>
    </section>
  );
}

function SessionList({ list, timezone }: { list: SetupSessionsResponse | 'loading' | 'error' | undefined; timezone: string }) {
  const { t, locale } = useI18n();
  if (list === undefined || list === 'loading') {
    return (
      <p className="flex items-center gap-2 px-3.5 py-3 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        {t('setup.sessionsLoading')}
      </p>
    );
  }
  if (list === 'error') return <p className="px-3.5 py-3 text-[12.5px] text-muted-foreground">{t('setup.sessionsError')}</p>;
  if (list.sessions.length === 0) return <p className="px-3.5 py-3 text-[12.5px] text-muted-foreground">{t('setup.sessionsNone')}</p>;
  let when: Intl.DateTimeFormat;
  try {
    when = new Intl.DateTimeFormat(locale === 'ro' ? 'ro-RO' : 'en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone || undefined });
  } catch {
    when = new Intl.DateTimeFormat(locale === 'ro' ? 'ro-RO' : 'en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  }
  return (
    <>
      <ul className="max-h-[260px] overflow-y-auto py-1" aria-label={t('setup.sessionsList')}>
        {list.sessions.map((session: DetectedSession) => (
          <li key={session.id} className="setup-session grid grid-cols-[76px_minmax(0,1fr)_auto] items-baseline gap-2.5 px-3.5 py-[5px] text-[12.5px]">
            <time dateTime={session.startedAt} className="whitespace-nowrap tabular-nums text-faint">{when.format(new Date(session.startedAt))}</time>
            <span className="min-w-0">
              <span className="block truncate text-foreground" title={session.title}>{session.title}</span>
              {session.workspace && <span className="block truncate text-[11.5px] text-muted-foreground">{session.workspace}</span>}
            </span>
            <span className="whitespace-nowrap tabular-nums text-faint">{session.messages === 1 ? t('setup.messagesOne') : t('setup.messagesMany', { count: session.messages })}</span>
          </li>
        ))}
      </ul>
      {list.total > list.sessions.length && (
        <p className="border-t border-border px-3.5 py-2 text-[12px] text-faint">{t('setup.sessionsMore', { count: list.total - list.sessions.length })}</p>
      )}
      <p className="border-t border-border px-3.5 py-2 text-[11.5px] text-faint">{t('setup.sessionsPrivate')}</p>
    </>
  );
}
