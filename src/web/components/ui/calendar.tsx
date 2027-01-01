import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Locale } from '../../../contracts.js';
import { useI18n } from '../../i18n.js';
import {
  addCalendarDays, addMonths, formatFullDateLabel, formatMonthLabel, monthGrid, parseCalendarDate, todayInTimezone, weekdayLabels,
} from '../../time.js';
import { Button } from './button.js';
import { cn } from './utils.js';

export interface CalendarProps {
  value?: string;
  onSelect: (date: string) => void;
  timezone: string;
  locale: Locale;
  className?: string;
}

export function Calendar({ value, onSelect, timezone, locale, className }: CalendarProps) {
  const { t } = useI18n();
  const today = todayInTimezone(timezone);
  const initial = parseCalendarDate(value ?? '') ? (value as string) : today;
  const initialParts = parseCalendarDate(initial) ?? { year: 2027, month: 1, day: 1 };
  const [view, setView] = useState({ year: initialParts.year, monthIndex: initialParts.month - 1 });
  const [focused, setFocused] = useState(initial);
  const shouldFocus = useRef(false);
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const days = useMemo(() => monthGrid(view.year, view.monthIndex), [view]);
  const weekdays = useMemo(() => weekdayLabels(locale), [locale]);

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
    <div className={cn('w-[300px] select-none', className)} data-testid="calendar">
      <div className="flex items-center justify-between gap-1 px-0.5 pb-3">
        <Button variant="ghost" size="iconSm" aria-label={t('date.previousMonth')} onClick={() => changeMonth(-1)}>
          <ChevronLeft />
        </Button>
        <div className="text-[15px] font-semibold tracking-tight" aria-live="polite">{monthLabel}</div>
        <Button variant="ghost" size="iconSm" aria-label={t('date.nextMonth')} onClick={() => changeMonth(1)}>
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 pb-1">
        {weekdays.map((weekday) => (
          <div key={weekday} className="flex h-8 items-center justify-center text-[12px] font-medium text-muted-foreground">
            {weekday}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5" role="group" aria-label={monthLabel} onKeyDown={onKeyDown}>
        {days.map(({ date, inMonth }) => {
          const selected = value === date;
          const isToday = date === today;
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
              aria-pressed={selected}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => {
                setFocused(date);
                onSelect(date);
              }}
              className={cn(
                'flex size-9 items-center justify-center rounded-lg text-[14px] font-medium tabular-nums transition-colors',
                inMonth ? 'text-foreground' : 'text-muted-foreground/40',
                !selected && 'hover:bg-accent',
                isToday && !selected && 'border border-brand-border bg-brand-soft text-brand',
                selected && 'bg-brand text-white shadow-sm hover:brightness-110',
              )}
            >
              {Number(date.slice(8, 10))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
