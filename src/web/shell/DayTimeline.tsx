import type { ReactNode } from 'react';
import type { Activity, Evidence, ReviewState } from '../../contracts.js';
import { Tooltip } from '../components/ui/tooltip.js';
import { cn } from '../components/ui/utils.js';
import { useI18n } from '../i18n.js';
import { formatCompactDuration, formatDuration, formatLocalTime } from '../time.js';
import { UNASSIGNED_COLOR, evidenceProject } from './projectColors.js';

interface Props {
  state: ReviewState;
  selectedIds: Set<string>;
  pinnedIds: Set<string>;
  colors: Map<string, string>;
  evidenceActivities: Map<string, Activity>;
  filters?: ReactNode;
}

function hourIn(instant: string, timezone: string): number {
  const [hour, minute] = formatLocalTime(instant, timezone).split(':').map(Number) as [number, number];
  return hour + minute / 60;
}

/**
 * The day at a glance: every evidence item placed at its local time on a working-hours lane,
 * coloured by project. Excluded and unselected items stay visible but quiet.
 */
export function DayTimeline({ state, selectedIds, pinnedIds, colors, evidenceActivities, filters }: Props) {
  const { t, locale } = useI18n();
  const timezone = state.profile.timezone;
  const items = state.threads.map((evidence) => {
    const start = hourIn(evidence.timestamp, timezone);
    const end = evidence.endTimestamp ? Math.max(start, hourIn(evidence.endTimestamp, timezone)) : start;
    return { evidence, start, end: end < start ? 24 : end };
  });
  const first = Math.min(8, ...items.map((item) => Math.floor(item.start)));
  const last = Math.max(20, ...items.map((item) => Math.ceil(item.end)));
  const span = Math.max(1, last - first);
  const pct = (hour: number): string => `${((hour - first) / span) * 100}%`;
  const hours = Array.from({ length: span + 1 }, (_, index) => first + index);
  const included = items.filter((item) => selectedIds.has(item.evidence.id) && !pinnedIds.has(item.evidence.id)).length;

  const legend = new Map<string, string>();
  for (const item of items) {
    if (pinnedIds.has(item.evidence.id)) continue;
    const project = evidenceProject(item.evidence, evidenceActivities);
    if (project) legend.set(project, colors.get(project) ?? UNASSIGNED_COLOR);
  }

  const describe = (evidence: Evidence, start: number, end: number): string => {
    const time = end > start && evidence.endTimestamp
      ? `${formatLocalTime(evidence.timestamp, timezone)}–${formatLocalTime(evidence.endTimestamp, timezone)}`
      : formatLocalTime(evidence.timestamp, timezone);
    return `${time}  ${evidence.title}`;
  };

  return (
    <section className="day-timeline pb-5 pt-6" aria-label={t('timeline.aria')}>
      <div className="mb-3.5 flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="day-total text-[26px] font-semibold leading-[30px] tracking-[-0.02em] tabular" aria-label={t('top.confirmed', { duration: formatDuration(state.summary.confirmedSeconds, locale) })}>
            {formatCompactDuration(state.summary.confirmedSeconds)}
          </span>
          <span className="text-muted-foreground">
            {t('timeline.confirmedFrom', { included, total: items.length })}
          </span>
        </div>
        <span className="flex-1" />
        {filters}
      </div>

      <div className="timeline-lane" role="img" aria-label={t('timeline.laneAria', { count: items.length })}>
        {hours.slice(1, -1).map((hour) => (
          <span key={hour} className="absolute inset-y-0 w-px bg-border" style={{ left: pct(hour) }} aria-hidden="true" />
        ))}
        {items.map(({ evidence, start, end }) => {
          const pinned = pinnedIds.has(evidence.id);
          const selected = selectedIds.has(evidence.id);
          const project = evidenceProject(evidence, evidenceActivities);
          const color = project ? colors.get(project) ?? UNASSIGNED_COLOR : UNASSIGNED_COLOR;
          const width = Math.max(0, end - start);
          return (
            <Tooltip key={evidence.id} content={describe(evidence, start, end)} side="top">
              <span
                className={cn('timeline-block', pinned && 'is-excluded', !pinned && !selected && 'opacity-35')}
                style={{ left: pct(start), width: width > 0 ? `max(4px, ${(width / span) * 100}%)` : '3px', background: color }}
              />
            </Tooltip>
          );
        })}
      </div>
      <div className="relative mt-1.5 h-4 text-[11px] text-faint tabular" aria-hidden="true">
        {hours.filter((hour) => (hour - first) % 2 === 0).map((hour) => (
          <span key={hour} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: pct(hour) }}>{String(hour % 24).padStart(2, '0')}</span>
        ))}
      </div>
      {legend.size > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
          {[...legend.entries()].map(([name, color]) => (
            <span key={name} className="inline-flex items-center gap-1.5">
              <i className="size-2 rounded-[2px]" style={{ background: color }} aria-hidden="true" />
              {name}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
