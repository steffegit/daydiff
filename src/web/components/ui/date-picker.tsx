import { CalendarDays, ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Locale } from '../../../contracts.js';
import { useI18n } from '../../i18n.js';
import { formatDateLabel, parseCalendarDate, todayInTimezone } from '../../time.js';
import { Button } from './button.js';
import { Calendar } from './calendar.js';
import { Popover, PopoverContent, PopoverTrigger } from './popover.js';
import { cn } from './utils.js';

export interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  timezone: string;
  locale: Locale;
  ariaLabel: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  clearable?: boolean;
  /** Replaces the default short date label on the trigger. */
  label?: ReactNode;
}

export function DatePicker({
  value, onChange, onClear, timezone, locale, ariaLabel, id, placeholder, disabled, className, triggerClassName, clearable = true, label,
}: DatePickerProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const valid = Boolean(parseCalendarDate(value));
  const today = todayInTimezone(timezone);

  const choose = (next: string): void => {
    onChange(next);
    setOpen(false);
  };

  return (
    <div className={cn('date-picker', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            variant="outline"
            disabled={disabled}
            aria-label={ariaLabel}
            data-testid={id ? `date-picker-${id}` : 'date-picker-trigger'}
            className={cn('justify-start gap-2 px-2.5 font-normal', triggerClassName)}
          >
            <CalendarDays className="size-3.5 text-muted-foreground" />
            <span className={cn('min-w-0 flex-1 truncate text-left', !valid && 'text-muted-foreground')}>
              {valid ? (label ?? formatDateLabel(value, locale)) : (placeholder ?? t('date.placeholder'))}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-faint" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-2.5">
          <Calendar value={valid ? value : undefined} onSelect={choose} timezone={timezone} locale={locale} />
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
            {clearable ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (onClear) onClear(); else onChange('');
                  setOpen(false);
                }}
              >
                {t('date.clear')}
              </Button>
            ) : <span />}
            <Button variant="secondary" size="sm" onClick={() => choose(today)}>
              {t('date.today')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
