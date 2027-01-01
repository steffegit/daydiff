import { CalendarDays, ChevronDown } from 'lucide-react';
import { useState } from 'react';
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
}

export function DatePicker({
  value, onChange, onClear, timezone, locale, ariaLabel, id, placeholder, disabled, className, triggerClassName, clearable = true,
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
            className={cn('justify-start gap-2.5 px-3.5 font-medium', triggerClassName)}
          >
            <CalendarDays className="size-[18px] text-muted-foreground" />
            <span className={cn('min-w-0 flex-1 truncate text-left', !valid && 'text-muted-foreground')}>
              {valid ? formatDateLabel(value, locale) : (placeholder ?? t('date.placeholder'))}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-3">
          <Calendar value={valid ? value : undefined} onSelect={choose} timezone={timezone} locale={locale} />
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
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
