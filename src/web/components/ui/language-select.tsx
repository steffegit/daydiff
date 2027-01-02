import { Globe } from 'lucide-react';
import type { Locale } from '../../../contracts.js';
import { LOCALES, useI18n } from '../../i18n.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select.js';
import { cn } from './utils.js';

export function LanguageSelect({ className, triggerClassName, onLocaleChange, testId = 'language-select' }: {
  className?: string;
  triggerClassName?: string;
  onLocaleChange?: (locale: Locale) => void;
  testId?: string;
}) {
  const { locale, setLocale, t } = useI18n();
  const change = (next: Locale): void => {
    if (onLocaleChange) onLocaleChange(next); else setLocale(next);
  };
  return (
    <div className={cn('language-select', className)}>
      <Select value={locale} onValueChange={(value) => change(value as Locale)}>
        <SelectTrigger
          aria-label={t('top.language')}
          data-testid={testId}
          className={cn('w-auto min-w-[112px] gap-1.5', triggerClassName)}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Globe className="size-3.5 shrink-0 text-muted-foreground" />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent align="end">
          {LOCALES.map((item) => (
            <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
