import { CheckCircle2, ChevronRight, EyeOff, ListChecks, MoreHorizontal, Search, SquareDashed, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Evidence, ReviewState } from '../contracts.js';
import { Checkbox } from './components/ui/checkbox.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from './components/ui/dropdown-menu.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { cn } from './components/ui/utils.js';
import { useI18n } from './i18n.js';
import { SourceIcon } from './shell/SourceIcon.js';
import { SnippetChatDialog, type InspectState } from './SnippetChatDialog.js';
import { formatCompactDuration, formatLocalTime } from './time.js';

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
  const [activeEvidenceId, setActiveEvidenceId] = useState<string | null>(null);
  const [inspected, setInspected] = useState<Record<string, InspectState>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const chatTriggerRef = useRef<HTMLElement | null>(null);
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

  /** Open the conversation popup; focus returns to the row when it closes. */
  const openConversation = (id: string): void => {
    chatTriggerRef.current = listRef.current?.querySelector<HTMLElement>(`[data-evidence-id="${CSS.escape(id)}"]`) ?? null;
    setActiveEvidenceId(id);
  };

  const inspect = async (id: string): Promise<void> => {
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

  const activeEvidence = activeEvidenceId ? state.threads.find((evidence) => evidence.id === activeEvidenceId) ?? null : null;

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
          const parts = evidence.metadata.parts ?? [];
          const length = duration(evidence);
          const via = source?.type === 'text' || source?.type === 'activity-csv' ? fileName(evidence.locator) : null;
          return (
            <article
              key={evidence.id}
              data-thread
              data-evidence-id={evidence.id}
              tabIndex={0}
              aria-haspopup="dialog"
              className={cn('thread-card evidence-row border-b border-border outline-offset-[-2px]', checked && !pinned && 'is-selected', pinned && 'is-pinned', activeEvidenceId === evidence.id && 'bg-muted')}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === ' ' && !pinned) { event.preventDefault(); onToggle(evidence.id, !checked); }
                if (event.key === 'Enter') { event.preventDefault(); openConversation(evidence.id); }
              }}
            >
              <div
                className={cn('flex h-9 cursor-pointer items-center gap-3 px-2 hover:bg-accent/60', pinned && 'text-faint')}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('button, [role="checkbox"], [role="menu"]')) return;
                  openConversation(evidence.id);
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
                    <DropdownMenuItem onSelect={() => openConversation(evidence.id)}>
                      <ChevronRight />
                      {t((parts.length || 1) === 1 ? 'threads.inspectOne' : 'threads.inspectMany', { count: parts.length || 1 })}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { openConversation(evidence.id); void inspect(evidence.id); }}>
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

            </article>
          );
        })}
      </div>
      {activeEvidence && (
        <SnippetChatDialog
          key={activeEvidence.id}
          evidence={activeEvidence}
          state={state}
          sourceLabel={sourceLabel(sources.get(activeEvidence.sourceId)?.type)}
          sourceType={sources.get(activeEvidence.sourceId)?.type}
          checked={selectedIds.has(activeEvidence.id)}
          pinned={pinnedIds.has(activeEvidence.id)}
          busy={busy}
          allowedParts={selectedParts[activeEvidence.id]}
          inspectState={inspected[activeEvidence.id]}
          onTogglePart={onTogglePart}
          onToggleEvidence={onToggle}
          onInspect={(id) => { void inspect(id); }}
          onClose={() => setActiveEvidenceId(null)}
          returnFocusTo={chatTriggerRef.current}
        />
      )}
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
