import { CalendarDays, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppleCalendarStatus, CalendarFeed } from '../../../contracts.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { cn } from '../../components/ui/utils.js';
import { useI18n } from '../../i18n.js';
import { formatLocal } from '../../time.js';
import { SettingsGroup, SubHeading } from '../SectionHeader.js';

interface Props {
  profileId: string;
  timezone: string;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

/** Calendars read from their secret iCal address: Google, Outlook, iCloud, Fastmail, Proton. */
export function CalendarFeedsGroup({ profileId, timezone, onChanged, onError, onToast }: Props) {
  const { t, locale } = useI18n();
  const [feeds, setFeeds] = useState<CalendarFeed[]>([]);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [apple, setApple] = useState<AppleCalendarStatus | null>(null);
  const [appleBusy, setAppleBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api<{ feeds: CalendarFeed[] }>(`/api/calendars?profileId=${encodeURIComponent(profileId)}`)
      .then((result) => { if (!cancelled) setFeeds(result.feeds); })
      .catch(() => undefined);
    void api<{ apple: AppleCalendarStatus }>(`/api/calendars/apple?profileId=${encodeURIComponent(profileId)}`)
      .then((result) => { if (!cancelled) setApple(result.apple); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [profileId]);

  const toggleApple = async (): Promise<void> => {
    if (!apple) return;
    setAppleBusy(true);
    try {
      if (apple.connected) {
        const result = await api<{ apple: AppleCalendarStatus }>('/api/calendars/apple/disconnect', { method: 'POST', body: { profileId } });
        setApple(result.apple);
        onToast(t('calendars.apple.stopped'));
      } else {
        const result = await api<{ apple: AppleCalendarStatus; imported: number }>('/api/calendars/apple/connect', { method: 'POST', body: { profileId } });
        setApple(result.apple);
        onToast(t('calendars.apple.connected', { count: result.apple.records }));
      }
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : t('calendars.addError'));
      void api<{ apple: AppleCalendarStatus }>(`/api/calendars/apple?profileId=${encodeURIComponent(profileId)}`).then((result) => setApple(result.apple)).catch(() => undefined);
    } finally { setAppleBusy(false); }
  };

  const appleLine = (status: AppleCalendarStatus): string => {
    if (status.connected) return status.lastError ?? t('calendars.apple.reading', { count: status.records });
    if (status.access === 'denied' || status.access === 'write-only') return t('calendars.apple.denied');
    if (status.access === 'restricted') return t('calendars.apple.restricted');
    return t('calendars.apple.hint');
  };

  const add = async (): Promise<void> => {
    if (!url.trim()) return;
    setBusy(true);
    try {
      const result = await api<{ feed: CalendarFeed; imported: number }>('/api/calendars', { method: 'POST', body: { profileId, url: url.trim(), name: name.trim() || undefined } });
      setFeeds((current) => [...current, result.feed]);
      setUrl('');
      setName('');
      onToast(result.imported === 1 ? t('calendars.addedOne', { name: result.feed.name }) : t('calendars.added', { name: result.feed.name, count: result.imported }));
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('calendars.addError')); }
    finally { setBusy(false); }
  };

  const remove = async (feed: CalendarFeed): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ feeds: CalendarFeed[] }>('/api/calendars/remove', { method: 'POST', body: { profileId, feedId: feed.id } });
      setFeeds(result.feeds);
      onToast(t('calendars.removed', { name: feed.name }));
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('calendars.addError')); }
    finally { setBusy(false); }
  };

  return (
    <section>
      <SubHeading hint={t('calendars.hint')}>{t('calendars.title')}</SubHeading>
      <SettingsGroup className="calendar-feeds">
        {apple?.available ? (
          <div className="apple-calendar flex items-center gap-3 px-4 py-3">
            <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <strong className="block truncate font-medium">{t('calendars.apple.title')}</strong>
              <p className={cn('text-[12px]', apple.connected && apple.lastError ? 'text-destructive' : 'text-muted-foreground')}>{appleLine(apple)}</p>
            </div>
            <Button
              variant={apple.connected ? 'ghost' : 'secondary'}
              size="sm"
              disabled={appleBusy || apple.access === 'restricted'}
              onClick={() => { void toggleApple(); }}
            >
              {appleBusy && !apple.connected ? t('calendars.apple.asking') : apple.connected ? t('forges.stop') : t('forges.use')}
            </Button>
          </div>
        ) : null}
        {feeds.map((feed) => (
          <div key={feed.id} className="calendar-feed animate-rise flex items-center gap-3 px-4 py-3">
            <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <strong className="block truncate font-medium">{feed.name}</strong>
              <p className={cn('truncate text-[12px]', feed.lastError ? 'text-destructive' : 'text-muted-foreground')}>
                {feed.lastError
                  ? feed.lastError
                  : feed.fetchedAt
                    ? t('calendars.fetched', { address: feed.address, time: formatLocal(feed.fetchedAt, timezone, locale) })
                    : feed.address}
              </p>
            </div>
            <Button variant="ghost" size="iconSm" aria-label={t('calendars.remove', { name: feed.name })} disabled={busy} onClick={() => { void remove(feed); }}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <form
          className="calendar-feed-add grid gap-2.5 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_160px_auto] sm:items-end"
          onSubmit={(event) => { event.preventDefault(); void add(); }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="calendar-url">{t('calendars.address')}</Label>
            <Input id="calendar-url" type="url" autoComplete="off" spellCheck={false} placeholder="https://… .ics" value={url} onChange={(event) => setUrl(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="calendar-name">{t('calendars.name')}</Label>
            <Input id="calendar-name" placeholder={t('calendars.namePlaceholder')} value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <Button type="submit" variant="secondary" disabled={busy || !url.trim()}>
            <Plus />
            {t('calendars.add')}
          </Button>
        </form>
        <Disclosure title={t('calendars.whereTitle')} className="border-0 border-t border-border bg-transparent" summaryClassName="px-4 py-2 text-[12px] text-muted-foreground" contentClassName="px-4 pb-3">
          <ul className="space-y-1 text-[12.5px] leading-relaxed text-muted-foreground">
            <li>{t('calendars.whereGoogle')}</li>
            <li>{t('calendars.whereOutlook')}</li>
            <li>{t('calendars.whereIcloud')}</li>
            <li className="text-faint">{t('calendars.whereSecret')}</li>
          </ul>
        </Disclosure>
      </SettingsGroup>
    </section>
  );
}
