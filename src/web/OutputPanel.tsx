import { useEffect, useState } from 'react';
import type { Allocation, Audience, Locale, OutputFormat, ReportResult, ReviewState } from '../contracts.js';
import { api } from './api.js';
import { downloadText, formatDuration } from './time.js';

const AUDIENCES: Array<{ value: Audience; label: string; hint: string }> = [
  { value: 'daily', label: 'Daily update', hint: 'Confirmed outcomes, next steps and blockers. No times or rates.' },
  { value: 'weekly', label: 'Weekly review', hint: 'Consolidated achievements with opaque evidence references.' },
  { value: 'handover', label: 'Shift handover', hint: 'Current state, attempted actions, pending checks and known owner.' },
  { value: 'client', label: 'Client update', hint: 'Only the configured client boundary. No internal costs or other clients.' },
  { value: 'worklog', label: 'Jira worklog drafts', hint: 'Local drafts only. Confirmed time and verified or unverified issues.' },
  { value: 'allocation', label: 'Finance allocation', hint: 'Pending-review rows, policy reasons and estimated costs by currency.' },
];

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
      const result = await api<{ allocations: Allocation[] }>(`/api/allocations?profileId=${encodeURIComponent(state.profile.id)}`);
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

  useEffect(() => { void loadAllocations(); }, [state.profile.id, state.activities, state.profile.checkpoint]);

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
        method: 'POST', body: { profileId: state.profile.id, selectionId, audience, locale, format },
      });
      setReport(result);
      if (audience === 'allocation') await loadAllocations();
      onToast('Preview generated and saved locally. Nothing was sent externally.');
      return result;
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not generate preview');
      return null;
    } finally { setGenerating(false); }
  };

  const finalize = async (): Promise<void> => {
    try {
      await api('/api/finalize', { method: 'POST', body: { profileId: state.profile.id, selectionId } });
      onToast('Daily checkpoint finalized. Drafting alone never advances it.');
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not finalize daily'); }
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
    if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0) { onError('Split seconds must be positive whole numbers'); return; }
    if (a + b !== allocation.seconds) { onError(`Split lines must reconcile exactly: ${a + b} ≠ ${allocation.seconds} seconds`); return; }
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
      onToast('Allocation line split; seconds reconcile exactly.');
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not split allocation'); }
  };

  const extension = format === 'markdown' ? 'md' : format;
  const mime = format === 'json' ? 'application/json' : format === 'csv' ? 'text/csv' : 'text/markdown';
  const selectedAudience = AUDIENCES.find((item) => item.value === audience);
  const totalsByCurrency = new Map<string, { seconds: number; cost: number; missing: number }>();
  for (const allocation of allocations) {
    const key = allocation.currency ?? 'Unknown currency';
    const current = totalsByCurrency.get(key) ?? { seconds: 0, cost: 0, missing: 0 };
    current.seconds += allocation.seconds;
    if (allocation.estimatedCost === null) current.missing += 1; else current.cost += Number(allocation.estimatedCost);
    totalsByCurrency.set(key, current);
  }

  return (
    <section className="panel output-panel" aria-labelledby="output-heading">
      <div className="panel-heading">
        <div>
          <p className="step-label">Step 3 · Output</p>
          <h2 id="output-heading">Review & export</h2>
        </div>
        <span className="count-chip">{locale.toUpperCase()} · {format}</span>
      </div>
      <div className="audience-tabs" role="tablist" aria-label="Report audience">
        {AUDIENCES.map((item) => (
          <button key={item.value} type="button" role="tab" aria-selected={audience === item.value}
            className={`audience-tab ${audience === item.value ? 'is-active' : ''}`} onClick={() => setAudience(item.value)}>
            {item.label}
          </button>
        ))}
      </div>
      <p className="audience-hint">{selectedAudience?.hint}</p>
      <div className="output-controls">
        <label>Format
          <select value={format} onChange={(event) => setFormat(event.target.value as OutputFormat)}>
            {(['markdown', 'json', 'csv'] as OutputFormat[]).map((value) => <option key={value} value={value}>{FORMAT_LABEL[value]}</option>)}
          </select>
        </label>
        <label className="inline-check">
          <input type="checkbox" checked={noDiacritics} onChange={(event) => setNoDiacritics(event.target.checked)} /> Romanian without diacritics
        </label>
        <button type="button" className="primary-button" disabled={generating || busy} onClick={() => { void generate(); }}>
          {generating ? 'Generating…' : 'Generate preview'}
        </button>
      </div>
      <p className="privacy-note">Offline templates only. No model, account or network request is used. A change to evidence, time, project or policy marks outputs stale.</p>

      {report && (
        <div className="preview-block">
          <div className="preview-meta">
            <div>
              <strong>{report.stale ? 'Stale preview' : 'Saved locally'}</strong>
              <span>{report.audience} · {report.locale} · {report.format} · {report.id}</span>
            </div>
            <div className="preview-actions">
              <button type="button" className="text-button" onClick={() => { void navigator.clipboard?.writeText(report.content); onToast('Copied to clipboard.'); }}>Copy</button>
              <button type="button" className="text-button" onClick={() => downloadText(`daydiff-${report.audience}-${report.locale}.${report.format === 'markdown' ? 'md' : report.format}`, report.content, mime)}>Download</button>
            </div>
          </div>
          {report.stale && <p className="stale-banner" role="alert">Underlying review data changed. Regenerate before sharing or exporting.</p>}
          {report.warnings.length > 0 && <ul className="report-warnings">{report.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          <pre className="report-preview" tabIndex={0} aria-label="Generated output preview">{report.content}</pre>
        </div>
      )}
      {!report && <div className="empty-state preview-empty"><strong>No preview yet.</strong><p>Review the activities, choose an audience, then generate a preview. Nothing leaves this device.</p></div>}

      {audience === 'allocation' && (
        <div className="allocation-panel">
          <h3>Allocation lines</h3>
          <p className="micro-copy">Every row is PENDING_REVIEW with blank approved treatment. Split mixed work only when seconds reconcile exactly.</p>
          {allocations.length === 0 && <p className="micro-copy">No confirmed time to allocate.</p>}
          <div className="allocation-list">
            {allocations.map((allocation) => (
              <div key={allocation.id} className={`allocation-row ${allocation.parentId ? 'is-child' : ''}`}>
                <div className="allocation-main">
                  <strong>{allocation.project ?? 'Unknown project'} {allocation.issue ? `· ${allocation.issue}` : '· unmatched'}</strong>
                  <span>{formatDuration(allocation.seconds)} · {allocation.costCenter ?? 'no cost center'} · {allocation.budgetCategory ?? 'no budget category'}</span>
                  <span className={`suggestion suggestion-${allocation.suggestion.toLowerCase()}`}>{allocation.suggestion}</span>
                  <span>{allocation.estimatedCost !== null ? `${allocation.estimatedCost} ${allocation.currency ?? ''}` : 'Cost unknown (missing rate/currency)'}</span>
                  <span className="policy-ref">{allocation.policyVersion ? `Policy ${allocation.policyVersion}` : 'No policy'} · {allocation.reviewState} · approved: blank</span>
                  <p className="rationale">{allocation.rationale}</p>
                </div>
                {!allocation.parentId && allocation.seconds >= 2 && splitId !== allocation.id && (
                  <button type="button" className="text-button" onClick={() => openSplit(allocation)}>Split line</button>
                )}
                {splitId === allocation.id && (
                  <form className="split-allocation-form" onSubmit={(event) => { event.preventDefault(); void submitSplit(allocation); }}>
                    <fieldset>
                      <legend>Line 1</legend>
                      <label>Seconds<input type="number" value={splitA.seconds} onChange={(event) => setSplitA({ ...splitA, seconds: event.target.value })} /></label>
                      <label>Phase<input value={splitA.phase} onChange={(event) => setSplitA({ ...splitA, phase: event.target.value })} /></label>
                      <label>Work type<input value={splitA.workType} onChange={(event) => setSplitA({ ...splitA, workType: event.target.value })} /></label>
                    </fieldset>
                    <fieldset>
                      <legend>Line 2</legend>
                      <label>Seconds<input type="number" value={splitB.seconds} onChange={(event) => setSplitB({ ...splitB, seconds: event.target.value })} /></label>
                      <label>Phase<input value={splitB.phase} onChange={(event) => setSplitB({ ...splitB, phase: event.target.value })} /></label>
                      <label>Work type<input value={splitB.workType} onChange={(event) => setSplitB({ ...splitB, workType: event.target.value })} /></label>
                    </fieldset>
                    <p className="micro-copy">Reconciles {Number(splitA.seconds) + Number(splitB.seconds)} / {allocation.seconds} seconds</p>
                    <div className="form-actions">
                      <button type="submit" className="secondary-button">Apply split</button>
                      <button type="button" className="text-button" onClick={() => setSplitId(null)}>Cancel</button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
          {totalsByCurrency.size > 0 && (
            <div className="currency-totals">
              {[...totalsByCurrency.entries()].map(([currency, total]) => (
                <span key={currency}><strong>{currency}</strong> {total.missing > 0 ? `unknown (${total.missing} missing rate)` : total.cost.toFixed(2)} · {formatDuration(total.seconds)}</span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="checkpoint-box">
        <div>
          <strong>Daily checkpoint</strong>
          <p>{state.profile.checkpoint ? `Last finalized: ${state.profile.checkpoint}` : 'Not finalized yet. Suggested day uses the previous configured working day.'}</p>
        </div>
        <button type="button" className="secondary-button" disabled={busy || generating} onClick={() => { void finalize(); }}>
          Finalize daily checkpoint
        </button>
      </div>
      <p className="micro-copy">Finalizing is explicit and advances the checkpoint to the end of this window. Generating a draft never does.</p>
    </section>
  );
}
