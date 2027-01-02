import { Check, ChevronLeft, ChevronRight, Loader2, Menu, Moon, PanelLeft, PanelRight, Send, Sun, Undo2 } from 'lucide-react';
import { Button } from '../components/ui/button.js';
import { DatePicker } from '../components/ui/date-picker.js';
import { ShortcutLabel, Tooltip } from '../components/ui/tooltip.js';
import { cn } from '../components/ui/utils.js';
import type { JiraDayState } from '../day/JiraDialog.js';
import { useI18n } from '../i18n.js';
import { addCalendarDays, formatDateLabel, formatFullDateLabel, todayInTimezone } from '../time.js';

interface Props {
  date: string;
  timezone: string;
  busy: boolean;
  reviewed: boolean;
  /** Open "Needs you" items; shown as a count beside the date. */
  needsCount: number;
  jiraState: JiraDayState;
  theme: 'dark' | 'light';
  outputOpen: boolean;
  sidebarHidden: boolean;
  /** Keyboard shortcuts are on, so tooltips name them. */
  shortcuts?: boolean;
  compact: boolean;
  onChangeDate: (date: string) => void;
  onUndo: () => void;
  onConfirm: () => void;
  onReopen: () => void;
  onLogToJira: () => void;
  onToggleTheme: () => void;
  onToggleOutput: () => void;
  onShowSidebar: () => void;
}

export function DayHeader({
  date, timezone, busy, reviewed, needsCount, jiraState, theme, outputOpen, sidebarHidden, shortcuts, compact,
  onChangeDate, onUndo, onConfirm, onReopen, onLogToJira, onToggleTheme, onToggleOutput, onShowSidebar,
}: Props) {
  const { t, locale } = useI18n();
  const themeLabel = t('nav.switchTheme', { mode: t(theme === 'dark' ? 'nav.lightMode' : 'nav.darkMode') });
  return (
    <header className={cn('day-header @container/header app-drag flex h-[52px] shrink-0 items-center gap-1 border-b border-border pr-3 transition-[padding] duration-150 ease-out', sidebarHidden || compact ? 'traffic-pad' : 'pl-3')}>
      {sidebarHidden && (
        <Tooltip content={shortcuts ? <ShortcutLabel label={t('days.showSidebar')} keys="⌘B" /> : t('days.showSidebar')}>
          <Button variant="ghost" size="iconSm" aria-label={t('days.showSidebar')} onClick={onShowSidebar} className="mr-1 animate-fade-in">
            {compact ? <Menu /> : <PanelLeft />}
          </Button>
        </Tooltip>
      )}
      <Tooltip content={t('top.previousDay')}>
        <Button variant="ghost" size="iconSm" aria-label={t('top.previousDay')} disabled={busy} onClick={() => onChangeDate(addCalendarDays(date, -1))}>
          <ChevronLeft />
        </Button>
      </Tooltip>
      <Tooltip content={t('top.nextDay')}>
        <Button variant="ghost" size="iconSm" aria-label={t('top.nextDay')} disabled={busy} onClick={() => onChangeDate(addCalendarDays(date, 1))}>
          <ChevronRight />
        </Button>
      </Tooltip>
      <DatePicker
        value={date}
        onChange={onChangeDate}
        onClear={() => onChangeDate(todayInTimezone(timezone))}
        timezone={timezone}
        locale={locale}
        ariaLabel={t('top.workDate')}
        className="min-w-0"
        triggerClassName="day-title h-7 max-w-full shrink-0 border-transparent px-1.5 text-[14px] font-semibold hover:bg-accent [&>svg:first-child]:hidden"
        label={compact ? formatDateLabel(date, locale) : (
          <>
            <span className="hidden @3xl/header:inline">{formatFullDateLabel(date, locale)}</span>
            <span className="@3xl/header:hidden">{formatDateLabel(date, locale)}</span>
          </>
        )}
      />
      <span className="date-caption hidden min-w-0 truncate text-faint @3xl/header:inline">{timezone}</span>
      {reviewed ? (
        <span key="confirmed" className="day-state animate-badge ml-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2 text-[11.5px] font-medium leading-5 text-brand">
          <Check className="size-3" aria-hidden="true" />{t('day.confirmed')}
        </span>
      ) : needsCount > 0 ? (
        <span key={`needs-${needsCount}`} className="day-state animate-badge ml-1 inline-flex shrink-0 items-center rounded-full bg-warning/12 px-2 text-[11.5px] font-medium leading-5 text-warning tabular">
          {needsCount === 1 ? t('day.needsOne') : t('day.needsMany', { count: needsCount })}
        </span>
      ) : null}
      <span className="min-w-2 flex-1" />
      <Tooltip content={t('top.undoHint')}>
        <Button variant="ghost" size="iconSm" disabled={busy} onClick={onUndo} aria-label={t('top.undo')}>
          <Undo2 />
        </Button>
      </Tooltip>
      {reviewed && (
        <Button variant="ghost" size="sm" className="reopen-button" disabled={busy} onClick={onReopen}>
          <span className={cn(compact && 'sr-only')}>{t('day.reopen')}</span>
        </Button>
      )}
      <Tooltip content={!reviewed && jiraState === 'none' ? t('jira.confirmFirst') : t('jira.log')}>
        <Button
          variant={reviewed && (jiraState === 'none' || jiraState === 'draft') ? 'primary' : 'secondary'}
          size="sm"
          className={cn('jira-button ml-1', jiraState === 'logged' && 'text-brand')}
          disabled={busy || (!reviewed && jiraState === 'none')}
          onClick={onLogToJira}
        >
          {jiraState === 'logged' ? <Check /> : jiraState === 'waiting' ? <Loader2 className="animate-spin [animation-duration:2.4s]" /> : <Send />}
          <span className={cn(compact ? 'sr-only' : 'sr-only @2xl/header:not-sr-only')}>
            {jiraState === 'logged' ? t('jira.logged') : jiraState === 'waiting' ? t('jira.waiting') : t('jira.log')}
          </span>
        </Button>
      </Tooltip>
      {!reviewed && (
        <Tooltip content={t('day.confirmHint')}>
          <Button variant="primary" size="sm" className="finalize-button ml-1" disabled={busy} onClick={onConfirm}>
            <Check />
            <span className={cn(compact && 'sr-only')}>{t('day.confirm')}</span>
          </Button>
        </Tooltip>
      )}
      <Tooltip content={themeLabel}>
        <Button variant="ghost" size="iconSm" className="theme-toggle ml-1" aria-label={themeLabel} onClick={onToggleTheme}>
          {theme === 'dark' ? <Sun /> : <Moon />}
        </Button>
      </Tooltip>
      <Tooltip content={outputOpen ? t('output.hidePanel') : t('output.showPanel')}>
        <Button
          variant="ghost"
          size="iconSm"
          aria-label={outputOpen ? t('output.hidePanel') : t('output.showPanel')}
          aria-pressed={outputOpen}
          aria-controls="output-panel"
          className={cn('output-toggle', outputOpen && 'bg-accent text-foreground')}
          onClick={onToggleOutput}
        >
          <PanelRight />
        </Button>
      </Tooltip>
    </header>
  );
}
