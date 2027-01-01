import { CheckCircle2, Info, MoreHorizontal, Search, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Evidence, ReviewState } from '../contracts.js';
import { Badge } from './components/ui/badge.js';
import { Button } from './components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card.js';
import { Checkbox } from './components/ui/checkbox.js';
import { Disclosure } from './components/ui/disclosure.js';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './components/ui/dropdown-menu.js';
import { Input } from './components/ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { Tooltip } from './components/ui/tooltip.js';
import { cn } from './components/ui/utils.js';
import { useI18n } from './i18n.js';
import { formatLocal } from './time.js';

interface Props {
  state: ReviewState;
  selectedIds: Set<string>;
  selectedParts: Record<string, string[]>;
  busy: boolean;
  onToggle: (evidenceId: string, checked: boolean) => void;
  onTogglePart: (evidence: Evidence, partId: string, checked: boolean) => void;
  onDelete: (evidenceId: string) => void;
}

export function ThreadPanel({ state, selectedIds, selectedParts, busy, onToggle, onTogglePart, onDelete }: Props) {
  const { t, locale } = useI18n();
  const sourceLabel = (type: string | undefined): string => type ? t(`source.type.${type}` as 'source.type.text') : t('threads.sourceFallback');
  const [filter, setFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [inspected, setInspected] = useState<Record<string, { excerpt: string; locator: string } | 'loading' | 'error'>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const sources = new Map(state.sources.map((source) => [source.id, source]));
  const excludedEvidence = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const activity of state.activities) {
      if (activity.excluded || activity.private) for (const evidence of activity.evidence) map.set(evidence.id, true);
    }
    return map;
  }, [state.activities]);
  const pinnedByRule = useMemo(() => new Set(state.excludedEvidenceIds ?? []), [state.excludedEvidenceIds]);
  const isPinned = (evidence: Evidence): boolean => {
    const source = sources.get(evidence.sourceId);
    return Boolean(source?.hidden || source?.enabled === false || excludedEvidence.get(evidence.id) || pinnedByRule.has(evidence.id));
  };
  const visible = state.threads.filter((evidence) => {
    const source = sources.get(evidence.sourceId);
    if (sourceFilter !== 'all' && source?.type !== sourceFilter) return false;
    const haystack = `${evidence.title} ${evidence.excerpt} ${evidence.project ?? ''} ${evidence.issue ?? ''}`.toLowerCase();
    return haystack.includes(filter.toLowerCase());
  });
  const selectable = visible.filter((evidence) => !isPinned(evidence));
  const sourceTypes: string[] = [...new Set(state.threads.map((evidence) => sources.get(evidence.sourceId)?.type).filter((value): value is NonNullable<typeof value> => value !== undefined))];

  const toggleExpanded = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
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
    const next = items[index + (event.key === 'ArrowDown' ? 1 : -1)];
    next?.focus();
  };

  return (
    <Card className="threads-panel scroll-mt-24" id="step-evidence" aria-labelledby="threads-heading">
      <CardHeader className="gap-4 p-5 pb-4 sm:p-6 sm:pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-4">
            <span className="mt-0.5 hidden size-9 shrink-0 items-center justify-center rounded-full border border-brand-border bg-brand-soft text-[14px] font-semibold text-brand sm:flex" aria-hidden="true">2</span>
            <div className="min-w-0">
              <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-brand">{t('threads.step')}</p>
              <CardTitle id="threads-heading">{t('threads.title')}</CardTitle>
              <CardDescription className="mt-1.5 max-w-2xl">{t('threads.subtitle')}</CardDescription>
            </div>
          </div>
          <Badge variant="brand" className="count-chip px-3 py-1 text-[13px]" aria-label={t('threads.selectedAria', { count: selectedIds.size })}>
            {t('threads.selected', { count: selectedIds.size })}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-5 pt-0 sm:p-6 sm:pt-0">
        <div className="evidence-toolbar flex flex-col gap-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <label className="visually-hidden" htmlFor="thread-search">{t('threads.search')}</label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input id="thread-search" className="search-input h-10 pl-9" type="search" placeholder={t('threads.search')} value={filter} onChange={(event) => setFilter(event.target.value)} />
            </div>
            <label className="visually-hidden" htmlFor="source-filter">{t('threads.sourceType')}</label>
            <Select value={sourceFilter} onValueChange={setSourceFilter}>
              <SelectTrigger id="source-filter" aria-label={t('threads.sourceType')} className="source-filter h-10 w-full sm:w-[176px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('threads.allSources')}</SelectItem>
                {sourceTypes.map((type) => <SelectItem key={type} value={type}>{sourceLabel(type)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="select-actions flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || selectable.length === 0}
              onClick={() => selectable.forEach((evidence) => { if (!selectedIds.has(evidence.id)) onToggle(evidence.id, true); })}
            >
              {t('threads.selectAll', { count: selectable.length })}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || selectedIds.size === 0}
              onClick={() => { [...selectedIds].forEach((id) => onToggle(id, false)); }}
            >
              {t('threads.clearSelection')}
            </Button>
            <Tooltip content={t('threads.helperText')}>
              <button
                type="button"
                aria-label={t('threads.helperSummary')}
                className="ml-auto inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Info className="size-4" />
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="thread-list grid gap-3 sm:grid-cols-2" role="region" aria-label={t('threads.listAria')} ref={listRef} onKeyDown={onKeyDown} tabIndex={-1}>
          {visible.length === 0 && (
            <div className="empty-state col-span-full rounded-xl border border-dashed border-input bg-muted/30 px-5 py-10 text-center">
              <strong className="block text-[15px] font-semibold text-foreground">{t('threads.emptyTitle')}</strong>
              <p className="mt-1 text-[14px] text-muted-foreground">{t('threads.emptyBody')}</p>
            </div>
          )}
          {visible.map((evidence) => {
            const source = sources.get(evidence.sourceId);
            const pinned = isPinned(evidence);
            const checked = selectedIds.has(evidence.id);
            const isOpen = expanded.has(evidence.id);
            const parts = evidence.metadata.parts ?? [];
            const allowedParts = selectedParts[evidence.id];
            const inspectState = inspected[evidence.id];
            return (
              <article
                key={evidence.id}
                data-thread
                tabIndex={0}
                className={cn(
                  'thread-card flex flex-col rounded-xl border bg-background/50 p-4 transition-colors',
                  checked && !pinned ? 'is-selected border-brand-border bg-brand-soft/50' : 'border-border hover:border-input',
                  pinned && 'is-pinned border-dashed opacity-80',
                )}
                onKeyDown={(event) => {
                  if (event.key === ' ' && event.target === event.currentTarget && !pinned) {
                    event.preventDefault();
                    onToggle(evidence.id, !checked);
                  }
                }}
              >
                <div className="thread-topline flex items-start justify-between gap-2">
                  <div className="check-label flex min-w-0 items-center gap-2.5">
                    <Checkbox
                      aria-label={t('threads.selectAria', { title: evidence.title })}
                      checked={checked}
                      disabled={pinned || busy}
                      onCheckedChange={(value) => onToggle(evidence.id, value === true)}
                    />
                    <Badge variant="neutral" className="source-badge">{sourceLabel(source?.type)}</Badge>
                  </div>
                  <time className="shrink-0 text-[12.5px] tabular-nums text-muted-foreground" dateTime={evidence.timestamp}>
                    {formatLocal(evidence.timestamp, state.profile.timezone, locale)}
                  </time>
                </div>

                <h3 className="mt-3 text-[15.5px] font-semibold leading-snug tracking-tight">{evidence.title}</h3>
                <p className="thread-excerpt mt-1.5 line-clamp-3 text-[14px] leading-relaxed text-muted-foreground">{evidence.excerpt}</p>

                <div className="thread-meta mt-3 flex flex-wrap items-center gap-1.5">
                  {evidence.project && <Badge variant="outline">{evidence.project}</Badge>}
                  {evidence.issue && <Badge variant="brand" className="issue-chip font-mono text-[12px]">{evidence.issue}</Badge>}
                  {pinned && <Badge variant="warning" className="pinned-label">{source?.hidden ? t('threads.hidden') : t('threads.pinned')}</Badge>}
                </div>

                <div className="thread-actions mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="thread-inspect -ml-2 text-[13.5px]"
                    onClick={() => toggleExpanded(evidence.id)}
                    aria-expanded={isOpen}
                  >
                    {isOpen ? t('threads.hideEvidence') : t((parts.length || 1) === 1 ? 'threads.inspectOne' : 'threads.inspectMany', { count: parts.length || 1 })}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="iconSm" aria-label={t('threads.moreActions')}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => { void inspect(evidence.id); }}>
                        <CheckCircle2 className="size-4 text-muted-foreground" />
                        {t('threads.checkSource')}
                      </DropdownMenuItem>
                      <DropdownMenuItem destructive disabled={busy} onSelect={() => onDelete(evidence.id)}>
                        <Trash2 className="size-4" />
                        {t('common.delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {isOpen && (
                  <div className="evidence-detail mt-3 space-y-2.5 border-t border-border/70 pt-3">
                    {parts.length === 0 && <p className="snippet rounded-lg bg-muted/60 px-3 py-2 text-[13.5px] leading-relaxed text-muted-foreground">{evidence.excerpt}</p>}
                    {parts.map((part) => {
                      const partChecked = allowedParts === undefined ? true : allowedParts.includes(part.id);
                      return (
                        <div key={part.id} className="snippet-row flex items-start gap-2.5 rounded-lg border border-border/70 bg-card p-3">
                          <Checkbox
                            aria-label={`${part.actor} · ${formatLocal(part.timestamp, state.profile.timezone, locale)}`}
                            checked={checked && partChecked}
                            disabled={pinned || busy}
                            onCheckedChange={(value) => onTogglePart(evidence, part.id, value === true)}
                            className="mt-0.5"
                          />
                          <span className="min-w-0">
                            <span className="snippet-meta block text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{part.actor} · {formatLocal(part.timestamp, state.profile.timezone, locale)}</span>
                            <span className="snippet mt-1 block text-[13.5px] leading-relaxed text-secondary-foreground">{part.text}</span>
                          </span>
                        </div>
                      );
                    })}
                    {inspectState === 'loading' && <p className="text-[13px] text-muted-foreground">{t('threads.readingOriginal')}</p>}
                    {inspectState === 'error' && <p className="error-inline text-[13px] text-destructive">{t('threads.originalUnavailable')}</p>}
                    {inspectState && inspectState !== 'loading' && inspectState !== 'error' && (
                      <div className="source-read rounded-lg border border-border bg-card p-3">
                        <strong className="text-[13px] font-semibold">{t('threads.originalPreview')}</strong>
                        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{inspectState.excerpt}</p>
                      </div>
                    )}
                    <Disclosure title={t('threads.technical')} className="bg-muted/30" summaryClassName="px-3 py-2 text-[13px]">
                      <p className="native-ref break-all font-mono text-[12px] text-muted-foreground">
                        {t('threads.nativeRef')} <code>{evidence.locator}</code>
                      </p>
                    </Disclosure>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
