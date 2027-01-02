import { CalendarDays, Check, ChevronDown, FileText, List, PanelLeft, Search, Send, Settings } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DaySummary, Profile } from '../../contracts.js';
import { Calendar, type CalendarDayMark } from '../components/ui/calendar.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../components/ui/dropdown-menu.js';
import { ShortcutLabel, Tooltip, TooltipContent, TooltipRoot, TooltipTrigger } from '../components/ui/tooltip.js';
import { cn } from '../components/ui/utils.js';
import { useI18n, type TFunction } from '../i18n.js';
import { LogoMark } from '../Icons.js';
import { addCalendarDays, formatCompactDuration, formatFullDateLabel } from '../time.js';
import { UNASSIGNED_COLOR } from './projectColors.js';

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
  /** Opens the month's report for the company (YYYY-MM). */
  onMonthReport: (month: string) => void;
  timezone: string;
  /** The user's usual day; bars mark it and the hover card counts time past it. */
  usualDaySeconds: number;
  onOpenSettings: (trigger?: HTMLElement | null) => void;
  onOpenPalette: () => void;
  /** Keyboard shortcuts are on; their hints show only then. */
  shortcuts: boolean;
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
  if (day?.reviewed) return <Check key="ok" className="status-ok size-3.5 text-brand animate-badge" aria-hidden="true" />;
  if (day && day.needs > 0) return <span key="need" className="status-need size-[7px] rounded-full bg-warning animate-badge" aria-hidden="true" />;
  if (day && dayHasWork(day)) return <span key="todo" className="status-todo size-[7px] rounded-full shadow-[inset_0_0_0_1.3px_var(--muted-foreground)]" aria-hidden="true" />;
  return <span key="none" className="status-none size-[7px] rounded-full opacity-60 shadow-[inset_0_0_0_1.3px_var(--faint)]" aria-hidden="true" />;
}

/**
 * The day's confirmed time as a bar on a scale shared by every visible day (at least the usual
 * day, so long days still fit), with a tick where the usual day ends.
 */
function DayBar({ day, scale, usual }: { day: DaySummary; scale: number; usual: number }) {
  if (day.confirmedSeconds <= 0) return <span aria-hidden="true" />;
  const width = Math.max(8, Math.min(100, (day.confirmedSeconds / scale) * 100));
  return (
    <span className="day-bar relative block h-2" aria-hidden="true">
      <span className="absolute -top-px h-2.5 w-[1.5px] rounded-[1px] bg-muted-foreground/45" style={{ left: `${(usual / scale) * 100}%` }} />
      <span className="day-bar-fill absolute left-0 top-0.5 flex h-1 gap-px overflow-hidden rounded-[2px]" style={{ width: `${width}%` }}>
        {day.projects.map((project) => (
          <i key={project.name ?? ''} className={cn('block h-full', !day.reviewed && 'opacity-80')} style={{ flexGrow: project.seconds, background: project.color ?? UNASSIGNED_COLOR }} />
        ))}
      </span>
    </span>
  );
}

function DayCard({ day, usual }: { day: DaySummary; usual: number }) {
  const { t, locale } = useI18n();
  const over = day.confirmedSeconds - usual;
  const status = day.reviewed ? t('days.cardConfirmed') : day.needs > 0
    ? (day.needs === 1 ? t('day.needsOne') : t('day.needsMany', { count: day.needs }))
    : dayHasWork(day) ? t('days.cardNotConfirmed') : t('days.cardNothing');
  return (
    <div className="day-card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
      <div>
        <div className="flex items-baseline justify-between gap-3 text-[13px] font-semibold text-foreground">
          <span className="truncate">{formatFullDateLabel(day.date, locale)}</span>
          {day.confirmedSeconds > 0 && <span className="tabular">{formatCompactDuration(day.confirmedSeconds)}</span>}
        </div>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          {status}
          {over > 0 && <> · <span className="text-warning">{t('days.overUsual', { duration: formatCompactDuration(over), usual: formatCompactDuration(usual) })}</span></>}
        </p>
      </div>
      {day.projects.length > 0 && (
        <>
          <span className="flex h-1.5 gap-0.5 overflow-hidden rounded-[3px]">
            {day.projects.map((project) => <i key={project.name ?? ''} className="block h-full" style={{ flexGrow: project.seconds, background: project.color ?? UNASSIGNED_COLOR }} />)}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-muted-foreground">
            {day.projects.map((project) => (
              <span key={project.name ?? ''} className="inline-flex items-center gap-1.5">
                <i className="size-[7px] rounded-[2px]" style={{ background: project.color ?? UNASSIGNED_COLOR }} />
                {project.name ?? t('days.noProject')}
                <span className="tabular text-faint">{formatCompactDuration(project.seconds)}</span>
              </span>
            ))}
          </span>
        </>
      )}
      {day.tasks.length > 0 && (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-1 border-t border-border pt-2">
          {day.tasks.map((task) => (
            <li key={task.title} className="flex gap-2 text-[12.5px]">
              <span className="min-w-0 flex-1 truncate text-secondary-foreground">{task.title}</span>
              <span className="tabular text-muted-foreground">{formatCompactDuration(task.seconds)}</span>
            </li>
          ))}
        </ul>
      )}
      {day.jira !== 'none' && (
        <p className="flex items-center gap-1.5 border-t border-border pt-2 text-[12px] text-muted-foreground">
          {day.jira === 'logged' ? <Check className="size-3 text-brand" /> : <Send className="size-3" />}
          {day.jira === 'logged' ? t('days.jiraLogged') : day.jira === 'waiting' ? t('days.jiraWaiting') : t('days.jiraDraft')}
        </p>
      )}
    </div>
  );
}

function DayTail({ day }: { day: DaySummary }) {
  const { t } = useI18n();
  if (!day.reviewed && day.needs > 0) {
    return <span key={`n${day.needs}`} className="day-needs animate-badge inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning/15 px-1 text-[10.5px] font-semibold text-warning tabular">{day.needs}</span>;
  }
  if (day.jira === 'waiting' || day.jira === 'draft') return <Send className="day-jira size-3 text-faint" aria-label={day.jira === 'waiting' ? t('days.jiraWaiting') : t('days.jiraDraft')} />;
  if (day.jira === 'logged') return <Check className="day-jira size-3 text-faint" aria-label={t('days.jiraLogged')} />;
  return null;
}

export function Sidebar({
  profiles, profileId, onProfileChange, days, today, selectedDate, onSelectDate, view, onViewChange, onMonthView, onMonthReport,
  timezone, usualDaySeconds, onOpenSettings, onOpenPalette, shortcuts, onCollapse, className,
}: Props) {
  const [shownMonth, setShownMonth] = useState<string | null>(null);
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
  const barScale = Math.max(usualDaySeconds, ...groups.flatMap((group) => group.items.map((day) => day.confirmedSeconds)));

  return (
    <aside className={cn('app-sidebar flex min-h-0 flex-col border-r border-border bg-sidebar', className)} aria-label={t('nav.primary')}>
      <div className="app-drag flex h-[52px] shrink-0 items-center gap-2 traffic-pad pr-2">
        <span className="spacer flex-1" />
        {onCollapse && (
          <Tooltip content={shortcuts ? <ShortcutLabel label={t('days.hideSidebar')} keys="⌘B" /> : t('days.hideSidebar')}>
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
          {shortcuts && <kbd className="rounded border border-border px-1 font-sans text-[11px] leading-4 text-faint">⌘K</kbd>}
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
                    <TooltipRoot key={day.date} delayDuration={450}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          data-date={day.date}
                          aria-current={selected ? 'date' : undefined}
                          aria-label={dayMark(day, t, locale)?.label ?? formatFullDateLabel(day.date, locale)}
                          onClick={() => onSelectDate(day.date)}
                          className={cn(
                            'day-row mx-2 grid h-[30px] w-[calc(100%-1rem)] grid-cols-[14px_74px_minmax(0,1fr)_auto_16px] items-center gap-x-2 rounded-md px-2 text-left text-muted-foreground transition-colors duration-100 hover:bg-accent',
                            selected && 'is-selected bg-accent text-foreground',
                          )}
                        >
                          <span className="flex items-center justify-center"><StatusGlyph day={day} /></span>
                          <span className="truncate whitespace-nowrap">{shortDayLabel(day.date, locale)}</span>
                          <DayBar day={day} scale={barScale} usual={usualDaySeconds} />
                          {isToday ? <span className="text-[11px] text-faint">{t('days.today')}</span>
                            : day.holiday ? <span className="text-[11px] text-faint">{t('days.holiday')}</span>
                              : (
                                <span className={cn('tabular text-right text-[12px]', selected ? 'text-muted-foreground' : 'text-faint')}>
                                  {day.confirmedSeconds > 0 ? formatCompactDuration(day.confirmedSeconds) : day.evidenceCount > 0 ? t(day.evidenceCount === 1 ? 'days.itemsOne' : 'days.items', { count: day.evidenceCount }) : '—'}
                                </span>
                              )}
                          <span className="flex items-center justify-center"><DayTail day={day} /></span>
                        </button>
                      </TooltipTrigger>
                      {(dayHasWork(day) || day.reviewed) && (
                        <TooltipContent side="right" align="start" sideOffset={10} className="day-card-pop w-[288px] px-3.5 py-3">
                          <DayCard day={day} usual={usualDaySeconds} />
                        </TooltipContent>
                      )}
                    </TooltipRoot>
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
              onViewChange={(year, monthIndex) => { setShownMonth(`${year}-${String(monthIndex + 1).padStart(2, '0')}`); onMonthView(year, monthIndex); }}
            />
            <MonthSummary days={days} month={shownMonth ?? selectedDate.slice(0, 7)} onReport={onMonthReport} />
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
        </button>
      </div>
    </aside>
  );
}

function MonthSummary({ days, month, onReport }: { days: Map<string, DaySummary>; month: string; onReport: (month: string) => void }) {
  const { t } = useI18n();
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
      <button
        type="button"
        className="month-report-button -mx-2 mt-2 flex h-[30px] items-center gap-2 rounded-md px-2 text-left text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        onClick={() => onReport(month)}
      >
        <FileText className="size-3.5" />
        <span className="flex-1">{t('month.open')}</span>
      </button>
    </dl>
  );
}
