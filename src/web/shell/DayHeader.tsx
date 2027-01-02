import { Check, ChevronLeft, ChevronRight, Menu, Moon, PanelLeft, PanelRight, Sun, Undo2 } from 'lucide-react';
import { Button } from '../components/ui/button.js';
import { DatePicker } from '../components/ui/date-picker.js';
import { Tooltip } from '../components/ui/tooltip.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { addCalendarDays, formatDateLabel, formatFullDateLabel, todayInTimezone } from '../time.js';

interface Props {
  date: string;
  timezone: string;
  busy: boolean;
  reviewed: boolean;
  theme: 'dark' | 'light';
  outputOpen: boolean;
  sidebarHidden: boolean;
  compact: boolean;
  onChangeDate: (date: string) => void;
  onUndo: () => void;
  onFinalize: () => void;
  onToggleTheme: () => void;
  onToggleOutput: () => void;
  onShowSidebar: () => void;
}

export function DayHeader({
  date, timezone, busy, reviewed, theme, outputOpen, sidebarHidden, compact,
  onChangeDate, onUndo, onFinalize, onToggleTheme, onToggleOutput, onShowSidebar,
}: Props) {
  const { t, locale } = useI18n();
  const themeLabel = t('nav.switchTheme', { mode: t(theme === 'dark' ? 'nav.lightMode' : 'nav.darkMode') });
  return (
    <header className={cn('day-header app-drag flex h-[52px] shrink-0 items-center gap-1 border-b border-border pr-3', sidebarHidden && !compact ? 'traffic-pad' : 'pl-3')}>
      {sidebarHidden && (
        <Tooltip content={t('days.showSidebar')}>
          <Button variant="ghost" size="iconSm" aria-label={t('days.showSidebar')} onClick={onShowSidebar} className="mr-1">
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
        triggerClassName="day-title h-7 max-w-full border-transparent px-1.5 text-[14px] font-semibold hover:bg-accent [&>svg:first-child]:hidden"
        label={compact ? formatDateLabel(date, locale) : formatFullDateLabel(date, locale)}
      />
      <span className="date-caption hidden truncate text-faint md:inline">{timezone}</span>
      <span className="min-w-2 flex-1" />
      <Tooltip content={t('top.undoHint')}>
        <Button variant="ghost" size={compact ? 'iconSm' : 'sm'} disabled={busy} onClick={onUndo} aria-label={t('top.undo')}>
          <Undo2 />
          {!compact && <span>{t('top.undo')}</span>}
        </Button>
      </Tooltip>
      <Tooltip content={reviewed ? t('day.reviewedHint') : t('day.finalizeHint')}>
        <Button
          variant="secondary"
          size="sm"
          className={cn('finalize-button ml-1', reviewed && 'border-transparent text-brand')}
          disabled={busy}
          onClick={onFinalize}
        >
          <Check />
          <span className={cn(compact && 'sr-only')}>{reviewed ? t('day.reviewed') : t('day.finalize')}</span>
        </Button>
      </Tooltip>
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
