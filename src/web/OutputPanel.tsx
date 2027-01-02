import { AlertTriangle, Copy, Download, FileText, MoreHorizontal, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Allocation, Audience, Locale, OutputFormat, ReportResult, ReviewState } from '../contracts.js';
import { api } from './api.js';
import { Button } from './components/ui/button.js';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from './components/ui/dropdown-menu.js';
import { Input } from './components/ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { Tooltip } from './components/ui/tooltip.js';
import { cn } from './components/ui/utils.js';
import { CsvPreview } from './CsvPreview.js';
import { useI18n, type TranslationKey } from './i18n.js';
import { downloadText, formatCompactDuration } from './time.js';

const AUDIENCES: Audience[] = ['daily', 'weekly', 'handover', 'client', 'worklog', 'timesheet', 'allocation'];
const FORMAT_LABEL: Record<OutputFormat, string> = {
  markdown: 'Markdown', json: 'JSON', csv: 'CSV', harvest: 'Harvest CSV', toggl: 'Toggl CSV', clockify: 'Clockify CSV',
};
const BASE_FORMATS: OutputFormat[] = ['markdown', 'json', 'csv'];
/** The timesheet can also be a file for another time tracker's importer. */
const formatsFor = (audience: Audience): OutputFormat[] => audience === 'timesheet' ? [...BASE_FORMATS, 'harvest', 'toggl', 'clockify'] : BASE_FORMATS;
const isCsv = (format: OutputFormat): boolean => format !== 'markdown' && format !== 'json';
const DEFAULT_FORMAT: Record<Audience, OutputFormat> = {
  daily: 'markdown', weekly: 'markdown', handover: 'markdown', client: 'markdown', worklog: 'json', timesheet: 'markdown', allocation: 'csv',
};

interface Props {
  state: ReviewState;
  locale: Locale;
  selectionId: string;
  busy: boolean;
  /** Finance allocation is optional; its output is listed only while it is on. */
  financeEnabled: boolean;
  onClose?: () => void;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
  className?: string;
}

/** Renders the small markdown subset Daydiff templates produce: headings, bullets, paragraphs, `code`. */
function MarkdownPreview({ content, label, previous }: { content: string; label: string; previous: string | null }) {
  // Lines that are new since the last render get a brief highlight, so live updates are easy to spot.
  const before = previous === null ? null : new Set(previous.split(/\r?\n/).map((line) => line.trim()));
  const fresh = (line: string): string | undefined => (before && line.trim() && !before.has(line.trim()) ? 'animate-flash rounded-sm' : undefined);
  const inline = (text: string): ReactNode[] => text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 3) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <Fragment key={index}>{part}</Fragment>;
  });
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = (): void => {
    if (list.length === 0) return;
    const items = list;
    blocks.push(<ul key={`ul-${blocks.length}`}>{items.map((item, index) => <li key={`${index}:${item}`} className={fresh(`- ${item}`) ?? fresh(`* ${item}`)}>{inline(item)}</li>)}</ul>);
    list = [];
  };
  let table: string[] = [];
  const cells = (row: string): string[] => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
  const flushTable = (): void => {
    if (table.length === 0) return;
    const rows = table;
    table = [];
    const divider = rows[1] && /^\|?\s*:?-{3,}/.test(rows[1]) ? rows[1] : null;
    const head = divider ? cells(rows[0] ?? '') : null;
    const right = divider ? cells(divider).map((cell) => cell.endsWith(':')) : [];
    const body = (divider ? rows.slice(2) : rows).map(cells);
    blocks.push(
      <div key={`t-${blocks.length}`} className="report-table my-2 overflow-x-auto rounded-md border border-border">
        <table className="w-full border-collapse text-[12px]">
          {head && (
            <thead><tr>{head.map((cell, index) => <th key={index} className={cn('whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-medium text-muted-foreground', right[index] && 'text-right')}>{inline(cell)}</th>)}</tr></thead>
          )}
          <tbody>
            {body.map((row, rowIndex) => (
              <tr key={`${rowIndex}:${row.join('|')}`} className={cn('border-t border-border first:border-t-0', fresh(rows[rowIndex + (divider ? 2 : 0)] ?? ''))}>
                {row.map((cell, index) => <td key={index} className={cn('px-2 py-1.5 align-top [overflow-wrap:normal] [word-break:normal]', index < row.length - 1 ? 'whitespace-nowrap' : 'min-w-[180px]', right[index] && 'text-right tabular-nums')}>{inline(cell)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
  };
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(line)) { flush(); table.push(line); continue; }
    flushTable();
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) { list.push(bullet[1] ?? ''); continue; }
    flush();
    if (!line.trim()) continue;
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const Tag = `h${Math.min(4, (heading[1]?.length ?? 1) + 1)}` as 'h2';
      blocks.push(<Tag key={`h-${blocks.length}`}>{inline(heading[2] ?? '')}</Tag>);
    } else {
      blocks.push(<p key={`p-${blocks.length}:${line}`} className={fresh(line)}>{inline(line)}</p>);
    }
  }
  flush();
  flushTable();
  return <div className="report-preview-doc report-doc report-preview" role="document" tabIndex={0} aria-label={label}>{blocks}</div>;
}

export function OutputPanel({ state, locale, selectionId, busy, financeEnabled, onClose, onChanged, onError, onToast, className }: Props) {
  const { t } = useI18n();
  const [audience, setAudience] = useState<Audience>('daily');
  const [format, setFormat] = useState<OutputFormat>('markdown');
  const [report, setReport] = useState<ReportResult | null>(null);
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [generating, setGenerating] = useState(false);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [splitA, setSplitA] = useState({ seconds: '', phase: '', workType: '' });
  const [splitB, setSplitB] = useState({ seconds: '', phase: '', workType: '' });
  const [noDiacritics, setNoDiacritics] = useState(state.profile.noDiacritics);

  useEffect(() => { setNoDiacritics(state.profile.noDiacritics); }, [state.profile.noDiacritics]);

  const loadAllocations = async (): Promise<void> => {
    try {
      const query = new URLSearchParams({ profileId: state.profile.id });
      if (state.filters.clientId) query.set('clientId', state.filters.clientId);
      if (state.filters.projectId) query.set('projectId', state.filters.projectId);
      const result = await api<{ allocations: Allocation[] }>(`/api/allocations?${query.toString()}`);
      setAllocations(result.allocations);
    } catch { /* allocation list simply stays empty */ }
  };

  useEffect(() => { if (audience === 'allocation') void loadAllocations(); }, [audience, state.profile.id, state.activities, state.profile.checkpoint, state.filters.clientId, state.filters.projectId]);

  useEffect(() => { if (!financeEnabled && audience === 'allocation') chooseAudience('daily'); }, [financeEnabled]);

  const chooseAudience = (next: Audience): void => {
    setAudience(next);
    setFormat(DEFAULT_FORMAT[next]);
  };

  const generate = async (silent = false): Promise<ReportResult | null> => {
    setGenerating(true);
    try {
      if (noDiacritics !== state.profile.noDiacritics) {
        await api(`/api/profile/${state.profile.id}`, { method: 'PATCH', body: { noDiacritics } });
      }
      const result = await api<ReportResult>('/api/report', {
        method: 'POST', body: {
          profileId: state.profile.id, selectionId, audience, locale, format,
          clientId: state.filters.clientId, projectId: state.filters.projectId,
        },
      });
      setReport((current) => {
        previousContent.current = current && current.audience === result.audience && current.format === result.format ? current.content : null;
        return result;
      });
      if (audience === 'allocation') await loadAllocations();
      if (!silent) onToast(t('output.generatedToast'));
      return result;
    } catch (error) {
      if (!silent) onError(error instanceof Error ? error.message : t('output.generateError'));
      else setReport(null);
      return null;
    } finally { setGenerating(false); }
  };

  // The output follows the review: any change to the day, the audience or the format rebuilds it.
  const previousContent = useRef<string | null>(null);
  const signature = useMemo(() => JSON.stringify([
    state.profile.id, state.selection.id, state.window.start, state.filters, audience, format, locale, noDiacritics,
    state.activities.map((activity) => [activity.id, activity.revision, activity.timeEntries.map((entry) => `${entry.revision}:${entry.confirmedSeconds}`)]),
  ]), [state, audience, format, locale, noDiacritics]);
  const generateRef = useRef(generate);
  generateRef.current = generate;
  useEffect(() => {
    const timer = window.setTimeout(() => { void generateRef.current(true); }, 250);
    return () => window.clearTimeout(timer);
  }, [signature]);

  const openSplit = (allocation: Allocation): void => {
    const first = Math.floor(allocation.seconds / 2 / 60) * 60;
    setSplitId(allocation.id);
    setSplitA({ seconds: String(first), phase: allocation.phase ?? '', workType: allocation.workType ?? '' });
    setSplitB({ seconds: String(allocation.seconds - first), phase: allocation.phase ?? '', workType: allocation.workType ?? '' });
  };

  const submitSplit = async (allocation: Allocation): Promise<void> => {
    const a = Number(splitA.seconds);
    const b = Number(splitB.seconds);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0) { onError(t('output.splitErrorPositive')); return; }
    if (a + b !== allocation.seconds) { onError(t('output.splitErrorReconcile', { sum: a + b, total: allocation.seconds })); return; }
    try {
      await api(`/api/allocation/${allocation.id}/split`, {
        method: 'POST', body: {
          profileId: state.profile.id, lines: [
            { seconds: a, phase: splitA.phase || null, workType: splitA.workType || null },
            { seconds: b, phase: splitB.phase || null, workType: splitB.workType || null },
          ],
        },
      });
      setSplitId(null);
      await loadAllocations();
      if (report?.audience === 'allocation') await generate();
      onToast(t('output.splitToast'));
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('output.splitError')); }
  };

  const extension = format === 'markdown' ? 'md' : isCsv(format) ? 'csv' : format;
  const mime = format === 'json' ? 'application/json' : isCsv(format) ? 'text/csv' : 'text/markdown';
  const audienceLabel = (value: Audience): string => t(`output.audience.${value}.label` as TranslationKey);
  const audienceHint = (value: Audience): string => t(`output.audience.${value}.hint` as TranslationKey);
  const totalsByCurrency = new Map<string, { seconds: number; cost: number; missing: number }>();
  for (const allocation of allocations) {
    const key = allocation.currency ?? t('output.unknownCurrency');
    const current = totalsByCurrency.get(key) ?? { seconds: 0, cost: 0, missing: 0 };
    current.seconds += allocation.seconds;
    if (allocation.estimatedCost === null) current.missing += 1; else current.cost += Number(allocation.estimatedCost);
    totalsByCurrency.set(key, current);
  }
  const copy = (): void => {
    if (!report) return;
    void navigator.clipboard?.writeText(report.content);
    onToast(t('output.copyToast'));
  };

  return (
    <aside id="output-panel" className={cn('output-panel flex min-h-0 flex-col bg-sidebar', className)} aria-labelledby="output-heading">
      <h2 id="output-heading" className="visually-hidden">{t('output.heading')}</h2>
      <div className="app-drag flex h-[52px] shrink-0 items-center gap-1 border-b border-border pl-2 pr-2">
        <Select value={audience} onValueChange={(value) => chooseAudience(value as Audience)}>
          <SelectTrigger aria-label={t('output.audienceAria')} className="audience-select h-7 w-auto border-transparent px-2 font-semibold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AUDIENCES.filter((item) => item !== 'allocation' || financeEnabled).map((item) => <SelectItem key={item} value={item}>{audienceLabel(item)}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="flex-1" />
        <Select value={format} onValueChange={(value) => setFormat(value as OutputFormat)}>
          <SelectTrigger id="output-format" aria-label={t('output.format')} className="h-7 w-auto border-transparent px-2 text-muted-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {formatsFor(audience).map((value) => <SelectItem key={value} value={value}>{FORMAT_LABEL[value]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Tooltip content={report ? t('output.regenerate') : t('output.generate')}>
          <Button variant="ghost" size="iconSm" aria-label={report ? t('output.regenerate') : t('output.generate')} disabled={generating || busy} onClick={() => { void generate(); }}>
            <RefreshCw className={cn(generating && 'animate-spin')} />
          </Button>
        </Tooltip>
        {onClose && (
          <Tooltip content={t('output.hidePanel')}>
            <Button variant="ghost" size="iconSm" aria-label={t('output.hidePanel')} onClick={onClose}><X /></Button>
          </Tooltip>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="audience-hint px-5 pt-4 text-[12px] leading-relaxed text-faint">{audienceHint(audience)}</p>
        <p className="output-live flex items-center gap-1.5 px-5 pt-1.5 text-[11.5px] text-faint" aria-live="polite">
          <span className={cn('size-1.5 rounded-full bg-brand transition-opacity', generating ? 'animate-pulse' : 'opacity-60')} aria-hidden="true" />
          {t('output.live')}
        </p>

        {report ? (
          <div className="preview-block px-5 pb-6 pt-3">
            {report.stale && (
              <div className="stale-banner mb-3 flex items-center gap-2 rounded-md bg-warning/10 px-2.5 py-2 text-[12.5px] text-warning" role="alert">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span className="flex-1">{t('output.staleBanner')}</span>
                <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => { void generate(); }}>{t('output.regenerate')}</button>
              </div>
            )}
            {report.warnings.length > 0 && (
              <ul className="report-warnings mb-3 space-y-0.5 text-[12px] leading-relaxed text-warning">
                {report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            )}
            {report.format === 'markdown' && <MarkdownPreview content={report.content} previous={previousContent.current} label={t('output.previewAria')} />}
            {isCsv(report.format) && <CsvPreview content={report.content} title={audienceLabel(report.audience)} />}
            {report.format === 'json' && <pre className="report-preview" tabIndex={0} aria-label={t('output.previewAria')}>{report.content}</pre>}
          </div>
        ) : (
          <div className="empty-state preview-empty flex flex-col items-center px-6 py-14 text-center">
            <FileText className="mb-2 size-5 text-faint" />
            <strong className="text-[13px] font-medium">{t('output.emptyTitle')}</strong>
            <p className="mt-0.5 max-w-[260px] text-[12.5px] text-muted-foreground">{t('output.emptyBody')}</p>
            <Button variant="secondary" size="sm" className="mt-4" disabled={generating || busy} onClick={() => { void generate(); }}>
              {generating ? <RefreshCw className="animate-spin" /> : null}
              {generating ? t('output.generating') : t('output.generateAudience', { audience: audienceLabel(audience) })}
            </Button>
          </div>
        )}

        {audience === 'allocation' && (
          <section className="allocation-panel border-t border-border px-5 pb-6 pt-4" aria-labelledby="allocation-heading">
            <h3 id="allocation-heading" className="text-[13px] font-semibold">{t('output.allocationLines')}</h3>
            <p className="mt-0.5 text-[12px] leading-relaxed text-faint">{t('output.allocationNote')}</p>
            {allocations.length === 0 && <p className="mt-3 text-[12.5px] text-muted-foreground">{t('output.noConfirmedTime')}</p>}
            <div className="allocation-list mt-3 divide-y divide-border border-y border-border">
              {allocations.map((allocation) => (
                <div key={allocation.id} className={cn('allocation-row py-2.5', allocation.parentId && 'is-child border-l-2 border-l-brand-border pl-3')}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <strong className="truncate font-medium">{allocation.project ?? t('output.unknownProject')}</strong>
                        {allocation.issue ? <span className="font-mono text-[11.5px] text-muted-foreground">{allocation.issue}</span> : <span className="text-[12px] text-warning">{t('output.unmatched')}</span>}
                        <span className="ml-auto shrink-0 tabular">{formatCompactDuration(allocation.seconds)}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-muted-foreground">
                        <span className={cn('suggestion', `suggestion-${allocation.suggestion.toLowerCase()}`, allocation.suggestion === 'UNCLASSIFIED' ? 'text-warning' : 'text-brand')}>{allocation.suggestion}</span>
                        <span>{allocation.estimatedCost !== null ? `${allocation.estimatedCost} ${allocation.currency ?? ''}` : t('output.costUnknown')}</span>
                        <span className="text-faint">{allocation.costCenter ?? t('output.noCostCenter')}</span>
                      </div>
                      <p className="policy-ref mt-0.5 text-[11.5px] text-faint">{allocation.policyVersion ? t('output.policyVersion', { version: allocation.policyVersion }) : t('output.noPolicy')} · {allocation.reviewState} · {t('output.approvedBlank')}</p>
                      <p className="rationale mt-1 text-[12px] leading-relaxed text-muted-foreground">{allocation.rationale}</p>
                    </div>
                  </div>
                  {!allocation.parentId && allocation.seconds >= 2 && splitId !== allocation.id && (
                    <Button variant="secondary" size="sm" className="mt-2" onClick={() => openSplit(allocation)}>{t('output.splitLine')}</Button>
                  )}
                  {splitId === allocation.id && (
                    <form className="split-allocation-form mt-3 grid gap-3" onSubmit={(event) => { event.preventDefault(); void submitSplit(allocation); }}>
                      {([[t('output.line1'), splitA, setSplitA], [t('output.line2'), splitB, setSplitB]] as const).map(([legend, value, setValue]) => (
                        <fieldset key={legend} className="grid grid-cols-3 gap-2">
                          <legend className="mb-1 text-[12px] text-faint">{legend}</legend>
                          <label className="grid gap-1 text-[12px] text-muted-foreground">{t('output.seconds')}<Input type="number" value={value.seconds} onChange={(event) => setValue({ ...value, seconds: event.target.value })} /></label>
                          <label className="grid gap-1 text-[12px] text-muted-foreground">{t('output.phase')}<Input value={value.phase} onChange={(event) => setValue({ ...value, phase: event.target.value })} /></label>
                          <label className="grid gap-1 text-[12px] text-muted-foreground">{t('output.workType')}<Input value={value.workType} onChange={(event) => setValue({ ...value, workType: event.target.value })} /></label>
                        </fieldset>
                      ))}
                      <p className="text-[12px] text-faint">{t('output.reconciles', { sum: Number(splitA.seconds) + Number(splitB.seconds), total: allocation.seconds })}</p>
                      <div className="flex gap-2">
                        <Button type="submit" variant="primary" size="sm">{t('output.applySplit')}</Button>
                        <Button variant="ghost" size="sm" onClick={() => setSplitId(null)}>{t('common.cancel')}</Button>
                      </div>
                    </form>
                  )}
                </div>
              ))}
            </div>
            {totalsByCurrency.size > 0 && (
              <div className="currency-totals mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
                {[...totalsByCurrency.entries()].map(([currency, total]) => (
                  <span key={currency}><strong className="font-medium text-foreground">{currency}</strong> {total.missing > 0 ? t('output.unknownMissingRate', { count: total.missing }) : total.cost.toFixed(2)} · {formatCompactDuration(total.seconds)}</span>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <div className="preview-meta flex shrink-0 items-start gap-1.5 px-5 pb-2 pt-2 text-[12px] leading-snug text-faint">
        <ShieldCheck className="mt-px size-3.5 shrink-0" />
        <span className="min-w-0 flex-1">
          {report ? `${report.stale ? t('output.stale') : t('output.saved')} · ${report.audience} · ${report.locale} · ${report.format}` : t('output.privacyNote')}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 border-t border-border px-3 py-2.5">
        <Button variant="primary" size="sm" disabled={!report} onClick={copy}>
          <Copy />
          {t('common.copy')}
        </Button>
        <Button variant="secondary" size="sm" disabled={!report} onClick={() => { if (report) downloadText(`daydiff-${isCsv(report.format) && report.format !== 'csv' ? report.format : report.audience}-${report.locale}.${extension}`, report.content, mime); }}>
          <Download />
          {t('output.saveFile')}
        </Button>
        <span className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="iconSm" aria-label={t('output.moreOptions')}><MoreHorizontal /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuLabel>{t('output.options')}</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={noDiacritics} onCheckedChange={(value) => setNoDiacritics(value === true)}>
              {t('output.noDiacritics')}
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
