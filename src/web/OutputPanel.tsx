import { useEffect, useState } from 'react';
import type { Allocation, Audience, Locale, OutputFormat, ReportResult, ReviewState } from '../contracts.js';
import { api } from './api.js';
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
      <div className="panel-heading output-header">
        <div>
          <p className="step-label">{t('output.step')}</p>
          <h2 id="output-heading">{t('output.heading')}</h2>
        </div>
        <span className="count-chip">{locale.toUpperCase()} · {format}</span>
      </div>
      <div className="output-tabs">
        <div className="audience-tabs" role="tablist" aria-label={t('output.audienceAria')}>
          {AUDIENCES.map((item) => (
            <button key={item} type="button" role="tab" aria-selected={audience === item}
              className={`audience-tab ${audience === item ? 'is-active' : ''}`} onClick={() => setAudience(item)}>
              {audienceLabel(item)}
            </button>
          ))}
        </div>
        <p className="audience-hint">{audienceHint(audience)}</p>
      </div>
      <div className="output-controls output-toolbar">
        <label>{t('output.format')}
          <select value={format} onChange={(event) => setFormat(event.target.value as OutputFormat)}>
            {(['markdown', 'json', 'csv'] as OutputFormat[]).map((value) => <option key={value} value={value}>{FORMAT_LABEL[value]}</option>)}
          </select>
        </label>
        <label className="inline-check">
          <input type="checkbox" checked={noDiacritics} onChange={(event) => setNoDiacritics(event.target.checked)} /> {t('output.noDiacritics')}
        </label>
        <button type="button" className="primary-button" disabled={generating || busy} onClick={() => { void generate(); }}>
          {generating ? t('output.generating') : t('output.generate')}
        </button>
      </div>
      <p className="privacy-note">{t('output.privacyNote')}</p>

      {report && (
        <div className="preview-block">
          <div className="preview-meta">
            <div>
              <strong>{report.stale ? t('output.stale') : t('output.saved')}</strong>
              <span>{report.audience} · {report.locale} · {report.format} · {report.id}</span>
            </div>
            <div className="preview-actions">
              <button type="button" className="text-button" onClick={() => { void navigator.clipboard?.writeText(report.content); onToast(t('output.copyToast')); }}>{t('common.copy')}</button>
              <button type="button" className="text-button" onClick={() => downloadText(`daydiff-${report.audience}-${report.locale}.${report.format === 'markdown' ? 'md' : report.format}`, report.content, mime)}>{t('common.download')}</button>
            </div>
          </div>
          {report.stale && <p className="stale-banner" role="alert">{t('output.staleBanner')}</p>}
          {report.warnings.length > 0 && <ul className="report-warnings">{report.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          <pre className="report-preview" tabIndex={0} aria-label={t('output.previewAria')}>{report.content}</pre>
        </div>
      )}
      {!report && <div className="empty-state preview-empty"><strong>{t('output.emptyTitle')}</strong><p>{t('output.emptyBody')}</p></div>}

      {audience === 'allocation' && (
        <div className="allocation-panel">
          <h3>{t('output.allocationLines')}</h3>
          <p className="micro-copy">{t('output.allocationNote')}</p>
          {allocations.length === 0 && <p className="micro-copy">{t('output.noConfirmedTime')}</p>}
          <div className="allocation-list">
            {allocations.map((allocation) => (
              <div key={allocation.id} className={`allocation-row ${allocation.parentId ? 'is-child' : ''}`}>
                <div className="allocation-main">
                  <strong>{allocation.project ?? t('output.unknownProject')} {allocation.issue ? `· ${allocation.issue}` : t('output.unmatched')}</strong>
                  <span>{formatDuration(allocation.seconds, locale)} · {allocation.costCenter ?? t('output.noCostCenter')} · {allocation.budgetCategory ?? t('output.noBudgetCategory')}</span>
                  <span className={`suggestion suggestion-${allocation.suggestion.toLowerCase()}`}>{allocation.suggestion}</span>
                  <span>{allocation.estimatedCost !== null ? `${allocation.estimatedCost} ${allocation.currency ?? ''}` : t('output.costUnknown')}</span>
                  <span className="policy-ref">{allocation.policyVersion ? t('output.policyVersion', { version: allocation.policyVersion }) : t('output.noPolicy')} · {allocation.reviewState} · {t('output.approvedBlank')}</span>
                  <p className="rationale">{allocation.rationale}</p>
                </div>
                {!allocation.parentId && allocation.seconds >= 2 && splitId !== allocation.id && (
                  <button type="button" className="text-button" onClick={() => openSplit(allocation)}>{t('output.splitLine')}</button>
                )}
                {splitId === allocation.id && (
                  <form className="split-allocation-form" onSubmit={(event) => { event.preventDefault(); void submitSplit(allocation); }}>
                    <fieldset>
                      <legend>{t('output.line1')}</legend>
                      <label>{t('output.seconds')}<input type="number" value={splitA.seconds} onChange={(event) => setSplitA({ ...splitA, seconds: event.target.value })} /></label>
                      <label>{t('output.phase')}<input value={splitA.phase} onChange={(event) => setSplitA({ ...splitA, phase: event.target.value })} /></label>
                      <label>{t('output.workType')}<input value={splitA.workType} onChange={(event) => setSplitA({ ...splitA, workType: event.target.value })} /></label>
                    </fieldset>
                    <fieldset>
                      <legend>{t('output.line2')}</legend>
                      <label>{t('output.seconds')}<input type="number" value={splitB.seconds} onChange={(event) => setSplitB({ ...splitB, seconds: event.target.value })} /></label>
                      <label>{t('output.phase')}<input value={splitB.phase} onChange={(event) => setSplitB({ ...splitB, phase: event.target.value })} /></label>
                      <label>{t('output.workType')}<input value={splitB.workType} onChange={(event) => setSplitB({ ...splitB, workType: event.target.value })} /></label>
                    </fieldset>
                    <p className="micro-copy">{t('output.reconciles', { sum: Number(splitA.seconds) + Number(splitB.seconds), total: allocation.seconds })}</p>
                    <div className="form-actions">
                      <button type="submit" className="secondary-button">{t('output.applySplit')}</button>
                      <button type="button" className="text-button" onClick={() => setSplitId(null)}>{t('common.cancel')}</button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
          {totalsByCurrency.size > 0 && (
            <div className="currency-totals">
              {[...totalsByCurrency.entries()].map(([currency, total]) => (
                <span key={currency}><strong>{currency}</strong> {total.missing > 0 ? t('output.unknownMissingRate', { count: total.missing }) : total.cost.toFixed(2)} · {formatDuration(total.seconds, locale)}</span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="checkpoint-box">
        <div>
          <strong>{t('output.checkpoint')}</strong>
          <p>{state.profile.checkpoint ? t('output.lastFinalized', { time: state.profile.checkpoint }) : t('output.notFinalized')}</p>
        </div>
        <button type="button" className="secondary-button" disabled={busy || generating} onClick={() => { void finalize(); }}>
          {t('output.finalize')}
        </button>
      </div>
      <p className="micro-copy">{t('output.finalizeNote')}</p>
    </section>
  );
}
