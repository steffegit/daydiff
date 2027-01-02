import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Locale } from '../../../contracts.js';
import { useI18n } from '../../i18n.js';
import {
  addCalendarDays, addMonths, formatFullDateLabel, formatMonthLabel, monthGrid, parseCalendarDate, todayInTimezone, weekdayLabels,
} from '../../time.js';
import { Button } from './button.js';
import { cn } from './utils.js';

export interface CalendarDayMark {
  /** reviewed: daily update finalized; pending: has evidence or time but not reviewed. */
  tone: 'reviewed' | 'pending';
  /** 0..1 share of a full working day, drawn as a small bar under the date. */
  load?: number;
  label?: string;
}

export interface CalendarProps {
  value?: string;
  onSelect: (date: string) => void;
  timezone: string;
  locale: Locale;
  className?: string;
  /** Overrides the browser's notion of today (the demo runs on a frozen server clock). */
  today?: string;
  marks?: Record<string, CalendarDayMark>;
  onViewChange?: (year: number, monthIndex: number) => void;
  variant?: 'popover' | 'sidebar';
  testId?: string;
}

export function Calendar({ value, onSelect, timezone, locale, className, today: todayOverride, marks, onViewChange, variant = 'popover', testId = 'calendar' }: CalendarProps) {
  const { t } = useI18n();
  const today = todayOverride ?? todayInTimezone(timezone);
  const sidebar = variant === 'sidebar';
  const initial = parseCalendarDate(value ?? '') ? (value as string) : today;
  const initialParts = parseCalendarDate(initial) ?? { year: 2027, month: 1, day: 1 };
  const [view, setView] = useState({ year: initialParts.year, monthIndex: initialParts.month - 1 });
  const [focused, setFocused] = useState(initial);
  const shouldFocus = useRef(false);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const days = useMemo(() => monthGrid(view.year, view.monthIndex), [view]);
  const weekdays = useMemo(() => weekdayLabels(locale), [locale]);

  useEffect(() => {
    const parts = parseCalendarDate(value ?? '');
    if (!parts) return;
    setFocused(value as string);
    setView((current) => current.year === parts.year && current.monthIndex === parts.month - 1 ? current : { year: parts.year, monthIndex: parts.month - 1 });
  }, [value]);

  useEffect(() => { onViewChange?.(view.year, view.monthIndex); }, [view.year, view.monthIndex]);

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    dayRefs.current.get(focused)?.focus();
  }, [focused, view]);

  const moveFocus = (nextDate: string): void => {
    const parts = parseCalendarDate(nextDate);
    if (!parts) return;
    shouldFocus.current = true;
    setFocused(nextDate);
    setView((current) => {
      if (current.year === parts.year && current.monthIndex === parts.month - 1) return current;
      return { year: parts.year, monthIndex: parts.month - 1 };
    });
  };

  const changeMonth = (delta: number): void => {
    const next = addMonths(`${view.year}-${String(view.monthIndex + 1).padStart(2, '0')}-01`, delta);
    const parts = parseCalendarDate(next);
    if (!parts) return;
    setView({ year: parts.year, monthIndex: parts.month - 1 });
    const focusedParts = parseCalendarDate(focused) ?? parts;
    const lastDay = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
    const nextFocused = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(Math.min(focusedParts.day, lastDay)).padStart(2, '0')}`;
    setFocused(nextFocused);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    let next: string | null = null;
    if (event.key === 'ArrowLeft') next = addCalendarDays(focused, -1);
    else if (event.key === 'ArrowRight') next = addCalendarDays(focused, 1);
    else if (event.key === 'ArrowUp') next = addCalendarDays(focused, -7);
    else if (event.key === 'ArrowDown') next = addCalendarDays(focused, 7);
    else if (event.key === 'PageUp') next = addMonths(focused, -1);
    else if (event.key === 'PageDown') next = addMonths(focused, 1);
    else if (event.key === 'Home') {
      const parts = parseCalendarDate(focused);
      if (parts) {
        const weekday = (new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay() + 6) % 7;
        next = addCalendarDays(focused, -weekday);
      }
    } else if (event.key === 'End') {
      const parts = parseCalendarDate(focused);
      if (parts) {
        const weekday = (new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay() + 6) % 7;
        next = addCalendarDays(focused, 6 - weekday);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (event.target instanceof HTMLButtonElement && event.target.dataset.day) {
        event.preventDefault();
        onSelect(event.target.dataset.day);
      }
      return;
    }
    if (!next) return;
    event.preventDefault();
    moveFocus(next);
  };

  const tabbable = days.some((day) => day.date === focused) ? focused : (days[0]?.date ?? focused);
  const monthLabel = formatMonthLabel(view.year, view.monthIndex, locale);

  return (
    <div className={cn(sidebar ? 'w-full select-none' : 'w-[252px] select-none', className)} data-testid={testId}>
      <div className={cn('flex items-center justify-between gap-1', sidebar ? 'pb-1.5 pl-2' : 'px-0.5 pb-2')}>
        <Button variant="ghost" size="iconSm" aria-label={t('date.previousMonth')} onClick={() => changeMonth(-1)}>
          <ChevronLeft />
        </Button>
        <div className={cn('text-[13px] font-semibold', sidebar && 'order-first mr-auto')} aria-live="polite">{monthLabel}</div>
        <Button variant="ghost" size="iconSm" aria-label={t('date.nextMonth')} onClick={() => changeMonth(1)}>
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 pb-0.5">
        {weekdays.map((weekday) => (
          <div key={weekday} className="flex h-6 items-center justify-center text-[11px] text-faint">
            {weekday}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5" role="group" aria-label={monthLabel} onKeyDown={onKeyDown}>
        {days.map(({ date, inMonth }) => {
          const selected = value === date;
          const isToday = date === today;
          const mark = marks?.[date];
          return (
            <button
              key={date}
              type="button"
              ref={(node) => {
                if (node) dayRefs.current.set(date, node);
                else dayRefs.current.delete(date);
              }}
              data-day={date}
              data-selected={selected ? 'true' : undefined}
              data-today={isToday ? 'true' : undefined}
              tabIndex={date === tabbable ? 0 : -1}
              aria-label={formatFullDateLabel(date, locale)}
              title={mark?.label}
              data-mark={mark?.tone}
              aria-pressed={selected}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => {
                setFocused(date);
                onSelect(date);
              }}
              className={cn(
                'relative flex items-center justify-center rounded-md text-[12.5px] tabular-nums transition-colors',
                sidebar ? 'h-8 w-full flex-col gap-[3px] pt-0.5' : 'size-8',
                inMonth ? 'text-foreground' : 'text-faint/60',
                !selected && 'hover:bg-accent',
                isToday && !selected && 'font-semibold text-brand',
                selected && 'bg-primary font-semibold text-primary-foreground',
              )}
            >
              <span className="leading-none">{Number(date.slice(8, 10))}</span>
              {sidebar && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-[3px] rounded-full',
                    !mark && 'w-1 bg-transparent',
                    mark?.tone === 'reviewed' && (selected ? 'bg-primary-foreground/50' : 'bg-faint'),
                    mark?.tone === 'pending' && (selected ? 'bg-primary-foreground' : 'bg-brand'),
                  )}
                  style={mark ? { width: `${Math.round(4 + Math.min(1, mark.load ?? 0) * 14)}px` } : undefined}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
