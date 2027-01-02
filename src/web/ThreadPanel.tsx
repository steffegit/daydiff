import { CheckCircle2, ChevronRight, EyeOff, ListChecks, MoreHorizontal, Search, SquareDashed, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Evidence, ReviewState } from '../contracts.js';
import { Checkbox } from './components/ui/checkbox.js';
import { Disclosure } from './components/ui/disclosure.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './components/ui/dropdown-menu.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { cn } from './components/ui/utils.js';
import { useI18n } from './i18n.js';
import { SourceIcon } from './shell/SourceIcon.js';
import { formatCompactDuration, formatLocal, formatLocalTime } from './time.js';

interface Props {
  state: ReviewState;
  selectedIds: Set<string>;
  selectedParts: Record<string, string[]>;
  pinnedIds: Set<string>;
  busy: boolean;
  onToggle: (evidenceId: string, checked: boolean) => void;
  onTogglePart: (evidence: Evidence, partId: string, checked: boolean) => void;
  onDelete: (evidenceId: string) => void;
}

/** Evidence the review can never include: hidden/disconnected sources, private or excluded activities, exclusion rules. */
export function pinnedEvidenceIds(state: ReviewState): Set<string> {
  const sources = new Map(state.sources.map((source) => [source.id, source]));
  const pinned = new Set(state.excludedEvidenceIds ?? []);
  for (const activity of state.activities) {
    if (activity.excluded || activity.private) for (const evidence of activity.evidence) pinned.add(evidence.id);
  }
  for (const evidence of state.threads) {
    const source = sources.get(evidence.sourceId);
    if (source?.hidden || source?.enabled === false) pinned.add(evidence.id);
  }
  return pinned;
}

function fileName(locator: string): string {
  const path = locator.split('#')[0] ?? locator;
  return path.split(/[\\/]/).pop() ?? path;
}

export function ThreadPanel({ state, selectedIds, selectedParts, pinnedIds, busy, onToggle, onTogglePart, onDelete }: Props) {
  const { t, locale } = useI18n();
  const sourceLabel = (type: string | undefined): string => type ? t(`source.type.${type}` as 'source.type.text') : t('threads.sourceFallback');
  const [filter, setFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [inspected, setInspected] = useState<Record<string, { excerpt: string; locator: string } | 'loading' | 'error'>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const sources = useMemo(() => new Map(state.sources.map((source) => [source.id, source])), [state.sources]);
  const timezone = state.profile.timezone;

  const visible = state.threads.filter((evidence) => {
    const source = sources.get(evidence.sourceId);
    if (sourceFilter !== 'all' && source?.type !== sourceFilter) return false;
    const haystack = `${evidence.title} ${evidence.excerpt} ${evidence.project ?? ''} ${evidence.issue ?? ''}`.toLowerCase();
    return haystack.includes(filter.toLowerCase());
  });
  const selectable = visible.filter((evidence) => !pinnedIds.has(evidence.id));
  const includedCount = state.threads.filter((evidence) => selectedIds.has(evidence.id) && !pinnedIds.has(evidence.id)).length;
  const sourceTypes: string[] = [...new Set(state.threads.map((evidence) => sources.get(evidence.sourceId)?.type).filter((value): value is NonNullable<typeof value> => value !== undefined))];

  const toggleExpanded = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const inspect = async (id: string): Promise<void> => {
    setExpanded((current) => new Set(current).add(id));
    setInspected((current) => ({ ...current, [id]: 'loading' }));
    try {
      const response = await fetch(`/api/evidence/${encodeURIComponent(id)}/source?profileId=${encodeURIComponent(state.profile.id)}`, {
        headers: { 'X-Daydiff-Token': sessionStorage.getItem('daydiff.sessionToken') ?? '' },
      });
      const body = await response.json() as { source?: { excerpt: string; locator: string }; error?: string };
      if (!response.ok || !body.source) throw new Error(body.error ?? 'Source unavailable');
      setInspected((current) => ({ ...current, [id]: body.source! }));
    } catch {
      setInspected((current) => ({ ...current, [id]: 'error' }));
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-thread]') ?? [])];
    const active = document.activeElement as HTMLElement | null;
    const index = active ? items.indexOf(active) : -1;
    if (index < 0) return;
    event.preventDefault();
    items[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  };

  const duration = (evidence: Evidence): string | null => {
    if (evidence.endTimestamp) {
      const seconds = (new Date(evidence.endTimestamp).getTime() - new Date(evidence.timestamp).getTime()) / 1000;
      if (seconds > 0) return formatCompactDuration(seconds);
    }
    if (typeof evidence.metadata.minutes === 'number') return formatCompactDuration(evidence.metadata.minutes * 60);
    return null;
  };

  return (
    <section className="threads-panel" id="step-evidence" aria-labelledby="threads-heading">
      <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 pb-1">
        <h2 id="threads-heading" className="text-[13px] font-semibold">{t('threads.title')}</h2>
        <span className="count-chip text-faint tabular" aria-label={t('threads.selectedAria', { count: selectedIds.size })}>
          {t('threads.includedOf', { included: includedCount, total: state.threads.length })}
        </span>
        <span className="flex-1" />
        <label className="relative flex items-center">
          <span className="visually-hidden">{t('threads.search')}</span>
          <Search className="pointer-events-none absolute left-2 size-3.5 text-faint" aria-hidden="true" />
          <input
            id="thread-search"
            type="search"
            className="h-7 w-[150px] rounded-md bg-transparent pl-7 pr-2 text-[12.5px] placeholder:text-faint hover:bg-accent focus:bg-accent focus:outline-none"
            placeholder={t('threads.searchShort')}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </label>
        {sourceTypes.length > 1 && (
          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger id="source-filter" aria-label={t('threads.sourceType')} className="source-filter h-7 w-auto border-transparent px-2 text-[12.5px] text-muted-foreground hover:text-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">{t('threads.allSources')}</SelectItem>
              {sourceTypes.map((type) => <SelectItem key={type} value={type}>{sourceLabel(type)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t('threads.selectionMenu')} className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
              <ListChecks className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              disabled={busy || selectable.length === 0}
              onSelect={() => selectable.forEach((evidence) => { if (!selectedIds.has(evidence.id)) onToggle(evidence.id, true); })}
            >
              <ListChecks />
              {t('threads.selectAll', { count: selectable.length })}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={busy || selectedIds.size === 0} onSelect={() => { [...selectedIds].forEach((id) => onToggle(id, false)); }}>
              <SquareDashed />
              {t('threads.clearSelection')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="thread-list border-t border-border" role="region" aria-label={t('threads.listAria')} ref={listRef} onKeyDown={onKeyDown} tabIndex={-1}>
        {visible.length === 0 && (
          <div className="empty-state border-b border-border px-2 py-6 text-center">
            <strong className="block text-[13px] font-medium text-foreground">{t('threads.emptyTitle')}</strong>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t('threads.emptyBody')}</p>
          </div>
        )}
        {visible.map((evidence) => {
          const source = sources.get(evidence.sourceId);
          const pinned = pinnedIds.has(evidence.id);
          const checked = selectedIds.has(evidence.id);
          const isOpen = expanded.has(evidence.id);
          const parts = evidence.metadata.parts ?? [];
          const allowedParts = selectedParts[evidence.id];
          const inspectState = inspected[evidence.id];
          const length = duration(evidence);
          const via = source?.type === 'text' || source?.type === 'activity-csv' ? fileName(evidence.locator) : null;
          return (
            <article
              key={evidence.id}
              data-thread
              tabIndex={0}
              aria-expanded={isOpen}
              className={cn('thread-card evidence-row border-b border-border outline-offset-[-2px]', checked && !pinned && 'is-selected', pinned && 'is-pinned', isOpen && 'bg-muted')}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === ' ' && !pinned) { event.preventDefault(); onToggle(evidence.id, !checked); }
                if (event.key === 'Enter') { event.preventDefault(); toggleExpanded(evidence.id); }
              }}
            >
              <div
                className={cn('flex h-9 items-center gap-3 px-2', !isOpen && 'hover:bg-accent/60', pinned && 'text-faint')}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button, [role="checkbox"], [role="menu"]')) return;
                  toggleExpanded(evidence.id);
                }}
              >
                <Checkbox
                  aria-label={t('threads.selectAria', { title: evidence.title })}
                  checked={checked && !pinned}
                  disabled={pinned || busy}
                  onCheckedChange={(value) => onToggle(evidence.id, value === true)}
                />
                <time className="w-[38px] shrink-0 text-muted-foreground tabular" dateTime={evidence.timestamp}>
                  {formatLocalTime(evidence.timestamp, timezone, locale)}
                </time>
                <span className="flex w-4 shrink-0 justify-center" title={sourceLabel(source?.type)}>
                  {pinned ? <EyeOff className="size-[15px] text-faint" aria-hidden="true" /> : <SourceIcon type={source?.type} />}
                </span>
                <span className="source-badge visually-hidden">{sourceLabel(source?.type)}</span>
                <h3 className={cn('min-w-0 flex-1 truncate text-[13px] font-normal', pinned ? 'text-faint' : 'text-foreground')}>
                  {evidence.title}
                  {via && <span className="ml-2 text-faint">{via}</span>}
                </h3>
                {pinned && <span className="pinned-label shrink-0 text-[12px] text-faint">{source?.hidden ? t('threads.hidden') : t('threads.pinned')}</span>}
                {evidence.issue && <span className="issue-chip shrink-0 rounded-[4px] bg-accent px-1.5 font-mono text-[11.5px] leading-[18px] text-muted-foreground">{evidence.issue}</span>}
                <span className="w-[44px] shrink-0 text-right text-faint tabular">{length ?? ''}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={t('threads.moreActions')} className="-mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-faint hover:bg-accent hover:text-foreground">
                      <MoreHorizontal className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => toggleExpanded(evidence.id)}>
                      <ChevronRight />
                      {isOpen ? t('threads.hideEvidence') : t((parts.length || 1) === 1 ? 'threads.inspectOne' : 'threads.inspectMany', { count: parts.length || 1 })}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { void inspect(evidence.id); }}>
                      <CheckCircle2 />
                      {t('threads.checkSource')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive disabled={busy} onSelect={() => onDelete(evidence.id)}>
                      <Trash2 />
                      {t('common.delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {isOpen && (
                <div className="evidence-detail space-y-2 pb-3 pl-[91px] pr-3">
                  {parts.length === 0 && <p className="snippet text-[12.5px] leading-relaxed text-muted-foreground">{evidence.excerpt}</p>}
                  {parts.length > 0 && (
                    <div className="space-y-0.5">
                      {parts.map((part) => {
                        const partChecked = allowedParts === undefined ? true : allowedParts.includes(part.id);
                        return (
                          <div key={part.id} className="snippet-row flex items-start gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-accent/60">
                            <Checkbox
                              aria-label={`${part.actor} · ${formatLocal(part.timestamp, timezone, locale)}`}
                              checked={checked && partChecked}
                              disabled={pinned || busy}
                              onCheckedChange={(value) => onTogglePart(evidence, part.id, value === true)}
                              className="mt-0.5"
                            />
                            <span className="min-w-0 text-[12.5px] leading-relaxed">
                              <span className="snippet-meta mr-2 text-faint">{part.actor} {formatLocalTime(part.timestamp, timezone, locale)}</span>
                              <span className="snippet text-secondary-foreground">{part.text}</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {inspectState === 'loading' && <p className="text-[12px] text-faint">{t('threads.readingOriginal')}</p>}
                  {inspectState === 'error' && <p className="error-inline text-[12px] text-destructive">{t('threads.originalUnavailable')}</p>}
                  {inspectState && inspectState !== 'loading' && inspectState !== 'error' && (
                    <div className="source-read border-l-2 border-brand-border pl-3">
                      <strong className="text-[12px] font-medium text-muted-foreground">{t('threads.originalPreview')}</strong>
                      <p className="mt-0.5 text-[12.5px] leading-relaxed text-secondary-foreground">{inspectState.excerpt}</p>
                    </div>
                  )}
                  <Disclosure title={t('threads.technical')} className="border-transparent" summaryClassName="px-0 py-1 text-[12px]" contentClassName="px-0 pb-1">
                    <p className="native-ref break-all font-mono text-[11.5px] text-faint">
                      {t('threads.nativeRef')} <code>{evidence.locator}</code>
                    </p>
                  </Disclosure>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function SectionHeading({ id, title, meta, children }: { id?: string; title: string; meta?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 pb-1">
      <h2 id={id} className="text-[13px] font-semibold">{title}</h2>
      {meta}
      <span className="flex-1" />
      {children}
    </div>
  );
}
