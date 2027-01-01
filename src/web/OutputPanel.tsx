import { Check, Copy, Download, FileText, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Allocation, Audience, Locale, OutputFormat, ReportResult, ReviewState } from '../contracts.js';
import { api } from './api.js';
import { Badge } from './components/ui/badge.js';
import { Button } from './components/ui/button.js';
import { Card } from './components/ui/card.js';
import { Input } from './components/ui/input.js';
import { Label } from './components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select.js';
import { Switch } from './components/ui/switch.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs.js';
import { useI18n, type TranslationKey } from './i18n.js';
import { downloadText, formatDuration } from './time.js';

const AUDIENCES: Audience[] = ['daily', 'weekly', 'handover', 'client', 'worklog', 'allocation'];
const FORMAT_LABEL: Record<OutputFormat, string> = { markdown: 'Markdown', json: 'JSON', csv: 'CSV' };

interface Props {
  state: ReviewState;
  locale: Locale;
  selectionId: string;
  busy: boolean;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

export function OutputPanel({ state, locale, selectionId, busy, onChanged, onError, onToast }: Props) {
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

  const loadAllocations = async (): Promise<void> => {
    try {
      const query = new URLSearchParams({ profileId: state.profile.id });
      if (state.filters.clientId) query.set('clientId', state.filters.clientId);
      if (state.filters.projectId) query.set('projectId', state.filters.projectId);
      const result = await api<{ allocations: Allocation[] }>(`/api/allocations?${query.toString()}`);
      setAllocations(result.allocations);
    } catch { /* allocation panel simply remains empty */ }
  };

  useEffect(() => {
    let cancelled = false;
    void api<{ report: ReportResult | null }>(`/api/report/latest?profileId=${encodeURIComponent(state.profile.id)}&audience=daily`)
      .then((result) => { if (!cancelled && result.report) setReport(result.report); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [state.profile.id]);

  useEffect(() => { void loadAllocations(); }, [state.profile.id, state.activities, state.profile.checkpoint, state.filters.clientId, state.filters.projectId]);

  useEffect(() => {
    setFormat(audience === 'allocation' ? 'csv' : audience === 'worklog' ? 'json' : 'markdown');
  }, [audience]);

  const generate = async (): Promise<ReportResult | null> => {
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
      setReport(result);
      if (audience === 'allocation') await loadAllocations();
      onToast(t('output.generatedToast'));
      return result;
    } catch (error) {
      onError(error instanceof Error ? error.message : t('output.generateError'));
      return null;
    } finally { setGenerating(false); }
  };

  const finalize = async (): Promise<void> => {
    try {
      await api('/api/finalize', { method: 'POST', body: { profileId: state.profile.id, selectionId } });
      onToast(t('output.finalizedToast'));
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('output.finalizeError')); }
  };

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
    } catch (error) { onError(error instanceof Error ? error.message : t('output.splitError')); }
  };

  const extension = format === 'markdown' ? 'md' : format;
  const mime = format === 'json' ? 'application/json' : format === 'csv' ? 'text/csv' : 'text/markdown';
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

  return (
    <section className="panel output-panel" aria-labelledby="output-heading">
      <div className="panel-heading mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-4">
          <span className="mt-0.5 hidden size-9 shrink-0 items-center justify-center rounded-full border border-brand-border bg-brand-soft text-[14px] font-semibold text-brand sm:flex" aria-hidden="true">4</span>
          <div className="min-w-0">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-brand">{t('output.step')}</p>
            <h2 id="output-heading" className="text-xl font-semibold tracking-tight sm:text-[22px]">{t('output.heading')}</h2>
            <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-muted-foreground">{t('output.subtitle')}</p>
          </div>
        </div>
        <Badge variant="neutral" className="count-chip px-3 py-1 text-[13px]">{locale.toUpperCase()} · {format}</Badge>
      </div>

      <Tabs value={audience} onValueChange={(value) => setAudience(value as Audience)}>
        <div className="output-tabs space-y-3">
          <TabsList className="audience-tabs h-auto w-full flex-wrap justify-start gap-1 sm:w-auto" aria-label={t('output.audienceAria')}>
            {AUDIENCES.map((item) => (
              <TabsTrigger key={item} value={item} className="audience-tab">
                {audienceLabel(item)}
              </TabsTrigger>
            ))}
          </TabsList>
          <p className="audience-hint text-[14px] leading-relaxed text-muted-foreground">{audienceHint(audience)}</p>
        </div>

        <TabsContent value={audience} className="mt-5 space-y-5">
          <Card className="output-controls p-4 sm:p-5">
            <div className="output-toolbar flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="flex flex-wrap items-end gap-4">
                <div className="grid w-[160px] gap-2">
                  <Label htmlFor="output-format">{t('output.format')}</Label>
                  <Select value={format} onValueChange={(value) => setFormat(value as OutputFormat)}>
                    <SelectTrigger id="output-format" aria-label={t('output.format')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['markdown', 'json', 'csv'] as OutputFormat[]).map((value) => <SelectItem key={value} value={value}>{FORMAT_LABEL[value]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="inline-check flex items-center gap-3 pb-2">
                  <Switch id="output-nodiacritics" aria-label={t('output.noDiacritics')} checked={noDiacritics} onCheckedChange={setNoDiacritics} />
                  <Label htmlFor="output-nodiacritics" className="cursor-pointer text-[14px] font-normal text-secondary-foreground">{t('output.noDiacritics')}</Label>
                </div>
              </div>
              <Button variant="primary" size="lg" disabled={generating || busy} onClick={() => { void generate(); }}>
                {generating ? <RefreshCw className="animate-spin" /> : <Sparkles />}
                {generating ? t('output.generating') : t('output.generate')}
              </Button>
            </div>
            <p className="privacy-note mt-4 flex items-center gap-2 border-t border-border pt-3 text-[13px] text-muted-foreground">
              <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
              {t('output.privacyNote')}
            </p>
          </Card>

          {report ? (
            <Card className="preview-block overflow-hidden">
              <div className="preview-meta flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
                <div className="flex min-w-0 items-start gap-2.5">
                  {report.stale ? <RefreshCw className="mt-0.5 size-4 shrink-0 text-warning" /> : <Check className="mt-0.5 size-4 shrink-0 text-success" />}
                  <div className="min-w-0">
                    <strong className="block text-[14.5px] font-semibold">{report.stale ? t('output.stale') : t('output.saved')}</strong>
                    <span className="mt-0.5 block break-all text-[12.5px] text-muted-foreground">{report.audience} · {report.locale} · {report.format} · {report.id}</span>
                  </div>
                </div>
                <div className="preview-actions flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => { void navigator.clipboard?.writeText(report.content); onToast(t('output.copyToast')); }}>
                    <Copy />
                    {t('common.copy')}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => downloadText(`daydiff-${report.audience}-${report.locale}.${extension}`, report.content, mime)}>
                    <Download />
                    {t('common.download')}
                  </Button>
                </div>
              </div>
              <div className="space-y-3 p-5">
                {report.stale && <p className="stale-banner rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13.5px] text-warning" role="alert">{t('output.staleBanner')}</p>}
                {report.warnings.length > 0 && (
                  <ul className="report-warnings space-y-1 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-2.5 pl-7 text-[13.5px] text-warning">
                    {report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                  </ul>
                )}
                <pre className="report-preview" tabIndex={0} aria-label={t('output.previewAria')}>{report.content}</pre>
              </div>
            </Card>
          ) : (
            <div className="empty-state preview-empty rounded-xl border border-dashed border-input bg-muted/30 px-5 py-12 text-center">
              <FileText className="mx-auto mb-2 size-6 text-muted-foreground" />
              <strong className="block text-[15px] font-semibold text-foreground">{t('output.emptyTitle')}</strong>
              <p className="mt-1 text-[14px] text-muted-foreground">{t('output.emptyBody')}</p>
            </div>
          )}

          {audience === 'allocation' && (
            <Card className="allocation-panel p-5">
              <h3 className="text-[16px] font-semibold">{t('output.allocationLines')}</h3>
              <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('output.allocationNote')}</p>
              {allocations.length === 0 && <p className="mt-3 text-[13.5px] text-muted-foreground">{t('output.noConfirmedTime')}</p>}
              <div className="allocation-list mt-4 space-y-3">
                {allocations.map((allocation) => (
                  <div key={allocation.id} className={`allocation-row rounded-xl border border-border bg-background/50 p-4 ${allocation.parentId ? 'is-child ml-4 border-l-2 border-l-brand-border' : ''}`}>
                    <div className="allocation-main flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <strong className="block text-[14.5px] font-semibold">{allocation.project ?? t('output.unknownProject')} {allocation.issue ? `· ${allocation.issue}` : t('output.unmatched')}</strong>
                        <span className="block text-[13.5px] text-muted-foreground">{formatDuration(allocation.seconds, locale)} · {allocation.costCenter ?? t('output.noCostCenter')} · {allocation.budgetCategory ?? t('output.noBudgetCategory')}</span>
                        <div className="flex flex-wrap items-center gap-2 text-[13px]">
                          <span className={`suggestion suggestion-${allocation.suggestion.toLowerCase()}`}><Badge variant={allocation.suggestion === 'UNCLASSIFIED' ? 'warning' : 'brand'}>{allocation.suggestion}</Badge></span>
                          <span className="text-secondary-foreground">{allocation.estimatedCost !== null ? `${allocation.estimatedCost} ${allocation.currency ?? ''}` : t('output.costUnknown')}</span>
                        </div>
                        <span className="policy-ref block text-[12.5px] text-muted-foreground">{allocation.policyVersion ? t('output.policyVersion', { version: allocation.policyVersion }) : t('output.noPolicy')} · {allocation.reviewState} · {t('output.approvedBlank')}</span>
                        <p className="rationale text-[13.5px] leading-relaxed text-muted-foreground">{allocation.rationale}</p>
                      </div>
                      {!allocation.parentId && allocation.seconds >= 2 && splitId !== allocation.id && (
                        <Button variant="secondary" size="sm" onClick={() => openSplit(allocation)}>{t('output.splitLine')}</Button>
                      )}
                    </div>
                    {splitId === allocation.id && (
                      <form className="split-allocation-form mt-4 border-t border-border pt-4" onSubmit={(event) => { event.preventDefault(); void submitSplit(allocation); }}>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <fieldset className="rounded-lg border border-border p-4">
                            <legend className="px-1 text-[13px] font-medium text-muted-foreground">{t('output.line1')}</legend>
                            <div className="grid gap-3">
                              <label className="grid gap-1.5 text-[13px] font-medium text-muted-foreground">{t('output.seconds')}<Input type="number" value={splitA.seconds} onChange={(event) => setSplitA({ ...splitA, seconds: event.target.value })} /></label>
                              <label className="grid gap-1.5 text-[13px] font-medium text-muted-foreground">{t('output.phase')}<Input value={splitA.phase} onChange={(event) => setSplitA({ ...splitA, phase: event.target.value })} /></label>
                              <label className="grid gap-1.5 text-[13px] font-medium text-muted-foreground">{t('output.workType')}<Input value={splitA.workType} onChange={(event) => setSplitA({ ...splitA, workType: event.target.value })} /></label>
                            </div>
                          </fieldset>
                          <fieldset className="rounded-lg border border-border p-4">
                            <legend className="px-1 text-[13px] font-medium text-muted-foreground">{t('output.line2')}</legend>
                            <div className="grid gap-3">
                              <label className="grid gap-1.5 text-[13px] font-medium text-muted-foreground">{t('output.seconds')}<Input type="number" value={splitB.seconds} onChange={(event) => setSplitB({ ...splitB, seconds: event.target.value })} /></label>
                              <label className="grid gap-1.5 text-[13px] font-medium text-muted-foreground">{t('output.phase')}<Input value={splitB.phase} onChange={(event) => setSplitB({ ...splitB, phase: event.target.value })} /></label>
                              <label className="grid gap-1.5 text-[13px] font-medium text-muted-foreground">{t('output.workType')}<Input value={splitB.workType} onChange={(event) => setSplitB({ ...splitB, workType: event.target.value })} /></label>
                            </div>
                          </fieldset>
                        </div>
                        <p className="mt-3 text-[13px] text-muted-foreground">{t('output.reconciles', { sum: Number(splitA.seconds) + Number(splitB.seconds), total: allocation.seconds })}</p>
                        <div className="form-actions mt-3 flex flex-wrap items-center gap-2">
                          <Button type="submit" variant="primary" size="sm">{t('output.applySplit')}</Button>
                          <Button variant="ghost" size="sm" onClick={() => setSplitId(null)}>{t('common.cancel')}</Button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
              </div>
              {totalsByCurrency.size > 0 && (
                <div className="currency-totals mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-border pt-4 text-[13.5px] text-muted-foreground">
                  {[...totalsByCurrency.entries()].map(([currency, total]) => (
                    <span key={currency}><strong className="text-foreground">{currency}</strong> {total.missing > 0 ? t('output.unknownMissingRate', { count: total.missing }) : total.cost.toFixed(2)} · {formatDuration(total.seconds, locale)}</span>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card className="checkpoint-box flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="min-w-0">
              <strong className="text-[15px] font-semibold">{t('output.checkpoint')}</strong>
              <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{state.profile.checkpoint ? t('output.lastFinalized', { time: state.profile.checkpoint }) : t('output.notFinalized')}</p>
            </div>
            <Button variant="secondary" disabled={busy || generating} onClick={() => { void finalize(); }}>
              <Check />
              {t('output.finalize')}
            </Button>
          </Card>
          <p className="text-[13px] leading-relaxed text-muted-foreground">{t('output.finalizeNote')}</p>
        </TabsContent>
      </Tabs>
    </section>
  );
}
