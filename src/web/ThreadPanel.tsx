import { useMemo, useRef, useState } from 'react';
import type { Evidence, ReviewState } from '../contracts.js';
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

const SOURCE_LABEL: Record<string, string> = {
  'claude-code': 'Claude Code', codex: 'Codex', text: 'Note', 'activity-csv': 'Activity CSV',
  'calendar-csv': 'Calendar', git: 'Git', manual: 'Manual', 'issue-catalog': 'Issue catalog',
};

export function ThreadPanel({ state, selectedIds, selectedParts, busy, onToggle, onTogglePart, onDelete }: Props) {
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
  const isPinned = (evidence: Evidence): boolean => {
    const source = sources.get(evidence.sourceId);
    return Boolean(source?.hidden || source?.enabled === false || excludedEvidence.get(evidence.id));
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
    <section className="panel threads-panel" aria-labelledby="threads-heading">
      <div className="panel-heading">
        <div>
          <p className="step-label">Sources</p>
          <h2 id="threads-heading">Evidence</h2>
        </div>
        <span className="count-chip" aria-label={`${selectedIds.size} selected`}>{selectedIds.size} selected</span>
      </div>
      <div className="evidence-toolbar">
        <div className="filter-row">
          <label className="visually-hidden" htmlFor="thread-search">Search evidence</label>
          <input id="thread-search" className="search-input" type="search" placeholder="Search evidence" value={filter} onChange={(event) => setFilter(event.target.value)} />
          <label className="visually-hidden" htmlFor="source-filter">Source type</label>
          <select id="source-filter" className="source-filter" value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
            <option value="all">All sources</option>
            {sourceTypes.map((type) => <option key={type} value={type}>{SOURCE_LABEL[type] ?? type}</option>)}
          </select>
        </div>
        <div className="select-actions">
          <button type="button" className="text-button" disabled={busy || selectable.length === 0}
            onClick={() => selectable.forEach((evidence) => { if (!selectedIds.has(evidence.id)) onToggle(evidence.id, true); })}>
            Select all in filter ({selectable.length})
          </button>
          <button type="button" className="text-button" disabled={busy || selectedIds.size === 0} onClick={() => {
            [...selectedIds].forEach((id) => onToggle(id, false));
          }}>Clear selection</button>
        </div>
        <details className="helper-note">
          <summary>Keyboard &amp; exclusions</summary>
          <p className="micro-copy">Use ↑ and ↓ to move between threads. Pinned exclusions are never selected by “Select all”.</p>
        </details>
      </div>
      <div className="thread-list" role="region" aria-label="Evidence list" ref={listRef} onKeyDown={onKeyDown} tabIndex={-1}>
        {visible.length === 0 && (
          <div className="empty-state">
            <strong>No evidence in this window.</strong>
            <p>Change the date, clear the filter, or import notes and local sources.</p>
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
            <article key={evidence.id} data-thread tabIndex={0} className={`thread-card thread-card-flat ${checked ? 'is-selected' : ''} ${pinned ? 'is-pinned' : ''}`}
              onKeyDown={(event) => {
                if (event.key === ' ' && event.target === event.currentTarget && !pinned) {
                  event.preventDefault();
                  onToggle(evidence.id, !checked);
                }
              }}>
              <div className="thread-topline">
                <label className="check-label">
                  <input type="checkbox" aria-label={`Select ${evidence.title}`} checked={checked} disabled={pinned || busy}
                    onChange={(event) => onToggle(evidence.id, event.target.checked)} />
                  <span className="source-badge">{SOURCE_LABEL[source?.type ?? ''] ?? source?.type ?? 'Source'}</span>
                </label>
                <time dateTime={evidence.timestamp}>{formatLocal(evidence.timestamp, state.profile.timezone)}</time>
              </div>
              <h3>{evidence.title}</h3>
              <p className="thread-excerpt">{evidence.excerpt}</p>
              <div className="thread-meta">
                {evidence.project && <span>{evidence.project}</span>}
                {evidence.issue && <span className="issue-chip">{evidence.issue}</span>}
                {pinned && <span className="pinned-label">Pinned exclusion · personal / hidden</span>}
                {source?.hidden && <span className="pinned-label">Hidden source</span>}
              </div>
              <div className="thread-actions">
                <button type="button" className="text-button thread-inspect" onClick={() => toggleExpanded(evidence.id)} aria-expanded={isOpen}>
                  {isOpen ? 'Hide evidence' : `Inspect ${parts.length || 1} snippet${parts.length === 1 ? '' : 's'}`}
                </button>
                <details className="thread-more">
                  <summary>More</summary>
                  <div className="thread-more-actions">
                    <button type="button" className="text-button" onClick={() => { void inspect(evidence.id); }}>Check source</button>
                    <button type="button" className="text-button danger" disabled={busy} onClick={() => onDelete(evidence.id)}>Delete</button>
                  </div>
                </details>
              </div>
              {isOpen && (
                <div className="evidence-detail">
                  <p className="native-ref">Native ref: <code>{evidence.locator}</code></p>
                  {parts.length === 0 && <p className="snippet">{evidence.excerpt}</p>}
                  {parts.map((part) => {
                    const partChecked = allowedParts === undefined ? true : allowedParts.includes(part.id);
                    return (
                      <label key={part.id} className="snippet-row">
                        <input type="checkbox" checked={checked && partChecked} disabled={pinned || busy}
                          onChange={(event) => onTogglePart(evidence, part.id, event.target.checked)} />
                        <span>
                          <span className="snippet-meta">{part.actor} · {formatLocal(part.timestamp, state.profile.timezone)}</span>
                          <span className="snippet">{part.text}</span>
                        </span>
                      </label>
                    );
                  })}
                  {inspectState === 'loading' && <p className="micro-copy">Re-reading the authorized original…</p>}
                  {inspectState === 'error' && <p className="error-inline">Original is unavailable; the stored redacted excerpt is shown instead.</p>}
                  {inspectState && inspectState !== 'loading' && inspectState !== 'error' && (
                    <div className="source-read">
                      <strong>Original re-read (redacted preview)</strong>
                      <p>{inspectState.excerpt}</p>
                      <code>{inspectState.locator}</code>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
