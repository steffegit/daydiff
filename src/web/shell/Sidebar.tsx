import { CalendarDays, Check, ChevronDown, List, PanelLeft, Search, Settings } from 'lucide-react';
import { useMemo } from 'react';
import type { DaySummary, Profile } from '../../contracts.js';
import { Calendar, type CalendarDayMark } from '../components/ui/calendar.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../components/ui/dropdown-menu.js';
import { Tooltip } from '../components/ui/tooltip.js';
import { cn } from '../components/ui/utils.js';
import { useI18n, type TFunction } from '../i18n.js';
import { LogoMark } from '../Icons.js';
import { addCalendarDays, formatCompactDuration, formatFullDateLabel } from '../time.js';

export type DaysView = 'list' | 'month';

/** A full working day, used to scale the calendar's load bars. */
const FULL_DAY_SECONDS = 8 * 3600;

interface Props {
  profiles: Profile[];
  profileId: string;
  onProfileChange: (id: string) => void;
  days: Map<string, DaySummary>;
  today: string | null;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  view: DaysView;
  onViewChange: (view: DaysView) => void;
  onMonthView: (year: number, monthIndex: number) => void;
  timezone: string;
  sourceStatus: { ready: number; total: number; unreadable: number };
  onOpenSettings: (trigger?: HTMLElement | null) => void;
  onOpenPalette: () => void;
  onCollapse?: () => void;
  className?: string;
}

function weekStart(date: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  return addCalendarDays(date, -weekday);
}

function shortDayLabel(date: string, locale: 'en' | 'ro'): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale === 'ro' ? 'ro-RO' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day))).replace(',', '');
}

function weekLabel(start: string, todayWeek: string | null, locale: 'en' | 'ro', t: TFunction): string {
  if (todayWeek && start === todayWeek) return t('days.thisWeek');
  if (todayWeek && start === addCalendarDays(todayWeek, -7)) return t('days.lastWeek');
  const [year, month, day] = start.split('-').map(Number) as [number, number, number];
  const label = new Intl.DateTimeFormat(locale === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
  return t('days.weekOf', { date: label });
}

function dayHasWork(day: DaySummary): boolean {
  return day.evidenceCount > 0 || day.confirmedSeconds > 0;
}

export function dayMark(day: DaySummary | undefined, t: TFunction, locale: 'en' | 'ro'): CalendarDayMark | undefined {
  if (!day || (!dayHasWork(day) && !day.reviewed)) return undefined;
  const parts = [formatCompactDuration(day.confirmedSeconds)];
  if (day.evidenceCount > 0) parts.push(t(day.evidenceCount === 1 ? 'days.itemsOne' : 'days.items', { count: day.evidenceCount }));
  parts.push(day.reviewed ? t('days.reviewed') : t('days.notReviewed'));
  return { tone: day.reviewed ? 'reviewed' : 'pending', load: day.confirmedSeconds / FULL_DAY_SECONDS, label: `${formatFullDateLabel(day.date, locale)}: ${parts.join(', ')}` };
}

function StatusGlyph({ day }: { day: DaySummary | undefined }) {
  if (day?.reviewed) return <Check className="size-3.5 text-faint" aria-hidden="true" />;
  if (day && dayHasWork(day)) return <span className="size-[7px] rounded-full bg-brand" aria-hidden="true" />;
  return <span className="size-[7px] rounded-full shadow-[inset_0_0_0_1.3px_var(--faint)]" aria-hidden="true" />;
}

export function Sidebar({
  profiles, profileId, onProfileChange, days, today, selectedDate, onSelectDate, view, onViewChange, onMonthView,
  timezone, sourceStatus, onOpenSettings, onOpenPalette, onCollapse, className,
}: Props) {
  const { t, locale } = useI18n();
  const profile = profiles.find((item) => item.id === profileId);
  const kindLabel = (kind: Profile['kind']): string => t(kind === 'work' ? 'onboarding.kind.work' : kind === 'client' ? 'onboarding.kind.client' : 'onboarding.kind.personal');

  const groups = useMemo(() => {
    const anchor = today ?? selectedDate;
    const visible = [...days.values()].filter((day) => {
      if (day.date > anchor && day.date !== selectedDate) return false;
      return day.workingDay || day.holiday || dayHasWork(day) || day.date === anchor || day.date === selectedDate;
    }).sort((a, b) => b.date.localeCompare(a.date));
    const byWeek = new Map<string, DaySummary[]>();
    for (const day of visible) {
      const key = weekStart(day.date);
      byWeek.set(key, [...(byWeek.get(key) ?? []), day]);
    }
    return [...byWeek.entries()].map(([start, items]) => ({
      start, items, total: items.reduce((sum, day) => sum + day.confirmedSeconds, 0),
    }));
  }, [days, today, selectedDate]);

  const marks = useMemo(() => {
    const result: Record<string, CalendarDayMark> = {};
    for (const day of days.values()) {
      const mark = dayMark(day, t, locale);
      if (mark) result[day.date] = mark;
    }
    return result;
  }, [days, t, locale]);

  const todayWeek = today ? weekStart(today) : null;

  return (
    <aside className={cn('app-sidebar flex min-h-0 flex-col border-r border-border bg-sidebar', className)} aria-label={t('nav.primary')}>
      <div className="app-drag flex h-[52px] shrink-0 items-center gap-2 traffic-pad pr-2">
        <span className="spacer flex-1" />
        {onCollapse && (
          <Tooltip content={t('days.hideSidebar')}>
            <button type="button" aria-label={t('days.hideSidebar')} onClick={onCollapse} className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
              <PanelLeft className="size-4" />
            </button>
          </Tooltip>
        )}
      </div>

      <div className="px-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="profile-switcher flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left hover:bg-accent" aria-label={t('nav.profile')}>
              <LogoMark className="size-5 shrink-0 text-foreground" />
              <span className="min-w-0 flex-1 truncate font-semibold">{profile?.name ?? t('nav.profile')}</span>
              <ChevronDown className="size-3.5 shrink-0 text-faint" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-[232px]">
            <DropdownMenuLabel>{t('nav.profile')}</DropdownMenuLabel>
            {profiles.map((item) => (
              <DropdownMenuItem key={item.id} onSelect={() => onProfileChange(item.id)}>
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                <span className="text-[12px] text-faint">{kindLabel(item.kind)}</span>
                {item.id === profileId && <Check className="text-brand" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={onOpenPalette}
          className="mt-1.5 flex h-[30px] w-full items-center gap-2 rounded-md bg-accent px-2 text-left text-faint hover:text-muted-foreground"
        >
          <Search className="size-3.5" />
          <span className="flex-1">{t('palette.open')}</span>
          <kbd className="rounded border border-border px-1 font-sans text-[11px] leading-4 text-faint">⌘K</kbd>
        </button>
      </div>

      <div className="mt-3 flex items-center justify-between px-4 pb-1">
        <span className="text-[12px] text-faint">{t('days.title')}</span>
        <div className="days-view-toggle flex items-center gap-0.5" role="radiogroup" aria-label={t('days.viewAria')}>
          {(['list', 'month'] as const).map((mode) => (
            <Tooltip key={mode} content={mode === 'list' ? t('days.listView') : t('days.monthView')}>
              <button
                type="button"
                role="radio"
                aria-checked={view === mode}
                aria-label={mode === 'list' ? t('days.listView') : t('days.monthView')}
                onClick={() => onViewChange(mode)}
                className={cn('inline-flex size-6 items-center justify-center rounded-[5px] text-faint hover:text-foreground', view === mode && 'bg-accent text-foreground')}
              >
                {mode === 'list' ? <List className="size-3.5" /> : <CalendarDays className="size-3.5" />}
              </button>
            </Tooltip>
          ))}
        </div>
      </div>

      <nav className="side-nav min-h-0 flex-1 overflow-y-auto pb-3" aria-label={t('days.title')}>
        {view === 'list' ? (
          <div className="day-list">
            {groups.length === 0 && <p className="px-4 py-2 text-[12px] text-faint">{t('days.loading')}</p>}
            {groups.map((group) => (
              <div key={group.start} className="day-group">
                <div className="flex items-center justify-between px-4 pb-1 pt-2.5 text-[12px] text-faint">
                  <span>{weekLabel(group.start, todayWeek, locale, t)}</span>
                  {group.total > 0 && <span className="tabular">{formatCompactDuration(group.total)}</span>}
                </div>
                {group.items.map((day) => {
                  const selected = day.date === selectedDate;
                  const isToday = day.date === today;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      data-date={day.date}
                      aria-current={selected ? 'date' : undefined}
                      aria-label={dayMark(day, t, locale)?.label ?? formatFullDateLabel(day.date, locale)}
                      onClick={() => onSelectDate(day.date)}
                      className={cn(
                        'day-row mx-2 flex h-[30px] w-[calc(100%-1rem)] items-center gap-2.5 rounded-md px-2 text-left text-muted-foreground hover:bg-accent',
                        selected && 'is-selected bg-accent text-foreground',
                      )}
                    >
                      <span className="flex w-3.5 shrink-0 items-center justify-center"><StatusGlyph day={day} /></span>
                      <span className="min-w-0 flex-1 truncate">{shortDayLabel(day.date, locale)}</span>
                      {isToday && <span className="text-[11px] text-faint">{t('days.today')}</span>}
                      {!isToday && day.holiday && <span className="text-[11px] text-faint">{t('days.holiday')}</span>}
                      {!isToday && !day.holiday && (
                        <span className={cn('tabular text-[12px]', selected ? 'text-muted-foreground' : 'text-faint')}>
                          {day.confirmedSeconds > 0 ? formatCompactDuration(day.confirmedSeconds) : day.evidenceCount > 0 ? t(day.evidenceCount === 1 ? 'days.itemsOne' : 'days.items', { count: day.evidenceCount }) : '—'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        ) : (
          <div className="month-view px-2 pt-1">
            <Calendar
              variant="sidebar"
              testId="sidebar-calendar"
              value={selectedDate}
              onSelect={onSelectDate}
              timezone={timezone}
              locale={locale}
              today={today ?? undefined}
              marks={marks}
              onViewChange={onMonthView}
            />
            <MonthSummary days={days} selectedDate={selectedDate} />
          </div>
        )}
      </nav>

      <div className="shrink-0 border-t border-border p-2">
        <button
          type="button"
          className="settings-button flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-left text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={(event) => onOpenSettings(event.currentTarget)}
        >
          <Settings className="size-4" />
          <span className="flex-1">{t('nav.settings')}</span>
          <kbd className="font-sans text-[11px] text-faint">⌘,</kbd>
        </button>
        <button
          type="button"
          onClick={(event) => onOpenSettings(event.currentTarget)}
          className="source-status flex w-full items-center gap-2 px-2 pb-0.5 pt-1.5 text-left text-[12px] text-faint hover:text-muted-foreground"
          aria-label={t('source.status')}
        >
          <span className={cn('size-1.5 rounded-full', sourceStatus.unreadable > 0 ? 'bg-warning' : 'bg-brand')} aria-hidden="true" />
          {sourceStatus.unreadable > 0
            ? t('source.unreadable', { count: sourceStatus.unreadable })
            : t('source.ready', { readable: sourceStatus.ready, total: sourceStatus.total })}
        </button>
      </div>
    </aside>
  );
}

function MonthSummary({ days, selectedDate }: { days: Map<string, DaySummary>; selectedDate: string }) {
  const { t } = useI18n();
  const month = selectedDate.slice(0, 7);
  const inMonth = [...days.values()].filter((day) => day.date.startsWith(month));
  const total = inMonth.reduce((sum, day) => sum + day.confirmedSeconds, 0);
  const withWork = inMonth.filter(dayHasWork);
  const reviewed = withWork.filter((day) => day.reviewed).length;
  return (
    <dl className="mt-3 grid gap-1 border-t border-border px-2 pt-3 text-[12px]">
      <div className="flex justify-between"><dt className="text-faint">{t('days.monthConfirmed')}</dt><dd className="tabular text-muted-foreground">{formatCompactDuration(total)}</dd></div>
      <div className="flex justify-between"><dt className="text-faint">{t('days.monthReviewed')}</dt><dd className="tabular text-muted-foreground">{t('days.reviewedOf', { reviewed, total: withWork.length })}</dd></div>
      <div className="mt-2 flex items-center gap-3 text-faint">
        <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-3 rounded-full bg-brand" />{t('days.legendPending')}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-[3px] w-3 rounded-full bg-faint" />{t('days.legendReviewed')}</span>
      </div>
    </dl>
  );
}
