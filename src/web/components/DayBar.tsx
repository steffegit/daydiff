import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReviewState } from '../../contracts.js';
import { useI18n } from '../i18n.js';
import { addCalendarDays, formatDuration, formatLocal, todayInTimezone } from '../time.js';
import { Badge } from './ui/badge.js';
import { Button } from './ui/button.js';
import { DatePicker } from './ui/date-picker.js';
import { Tooltip } from './ui/tooltip.js';

interface Props {
  state: ReviewState;
  date: string;
  busy: boolean;
  onChangeDate: (date: string) => void | Promise<void>;
  onOpenSources: () => void;
}

export function DayBar({ state, date, busy, onChangeDate, onOpenSources }: Props) {
  const { t, locale } = useI18n();
  const readable = state.sources.filter((source) => !source.lastError && source.enabled).length;
  const pinned = state.sources.filter((source) => source.hidden).length;
  const unreadable = state.sources.filter((source) => Boolean(source.lastError)).length;
  const covered = state.sources.filter((source) => source.coverage.first).map((source) => source.coverage);
  const firstCoverage = covered.map((coverage) => coverage.first ?? '').filter(Boolean).sort()[0];
  const lastCoverage = covered.map((coverage) => coverage.last ?? '').filter(Boolean).sort().at(-1);
  const timezone = state.profile.timezone;

  return (
    <section id="step-day" className="scroll-mt-24 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex items-center gap-2">
            <Tooltip content={t('top.previousDay')}>
              <Button
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={t('top.previousDay')}
                disabled={busy}
                onClick={() => { void onChangeDate(addCalendarDays(date, -1)); }}
              >
                <ChevronLeft />
              </Button>
            </Tooltip>
            <DatePicker
              value={date}
              onChange={(next) => { void onChangeDate(next); }}
              onClear={() => { void onChangeDate(todayInTimezone(timezone)); }}
              timezone={timezone}
              locale={locale}
              ariaLabel={t('top.workDate')}
              triggerClassName="h-11 min-w-[200px] px-4 text-[15px] sm:min-w-[240px]"
            />
            <Tooltip content={t('top.nextDay')}>
              <Button
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={t('top.nextDay')}
                disabled={busy}
                onClick={() => { void onChangeDate(addCalendarDays(date, 1)); }}
              >
                <ChevronRight />
              </Button>
            </Tooltip>
          </div>
          <div className="date-caption text-[13.5px] leading-snug text-muted-foreground">
            <span className="whitespace-nowrap font-medium text-secondary-foreground">
              {timezone} · {t('top.confirmed', { duration: formatDuration(state.summary.confirmedSeconds, locale) })}
            </span>
          </div>
          <Button variant="ghost" size="sm" className="ml-auto hidden sm:inline-flex" onClick={onOpenSources}>
            {t('day.manageSources')}
            <ArrowRight />
          </Button>
        </div>

        <div className="source-status flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/60 pt-3 text-[13px]" role="status" aria-label={t('source.status')}>
          <Badge variant={unreadable > 0 ? 'warning' : 'success'} className="gap-1.5">
            <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
            {t('source.ready', { readable, total: state.sources.length })}
          </Badge>
          {pinned > 0 && <span className="status-note text-muted-foreground">{t(pinned === 1 ? 'source.pinnedOne' : 'source.pinnedMany', { count: pinned })}</span>}
          {unreadable > 0 && <span className="status-note is-error font-medium text-warning">{t('source.unreadable', { count: unreadable })}</span>}
          {firstCoverage && lastCoverage && (
            <span className="coverage-text hidden text-muted-foreground md:inline">
              {t('source.coverage', { range: `${formatLocal(firstCoverage, timezone, locale)} → ${formatLocal(lastCoverage, timezone, locale)}` })}
            </span>
          )}
          <Button variant="ghost" size="sm" className="ml-auto sm:hidden" onClick={onOpenSources}>
            {t('day.manageSources')}
            <ArrowRight />
          </Button>
        </div>
      </div>
    </section>
  );
}
