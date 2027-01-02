import { ChevronLeft, ChevronRight, FileDown, Loader2, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../../contracts.js';
import type { MonthlyReport } from '../../reports/monthly.js';
import { api } from '../api.js';
import { Button } from '../components/ui/button.js';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog.js';
import { useI18n } from '../i18n.js';
import { formatCompactDuration } from '../time.js';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileId: string;
  /** YYYY-MM to open on. */
  month: string;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

interface MonthResponse { report: MonthlyReport; html: string; pdfAvailable: boolean }

function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, index - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function downloadBase64(filename: string, base64: string): void {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The monthly report for the company: confirmed time by project, issue and day, as a PDF. */
export function MonthReportDialog({ open, onOpenChange, profileId, month: initialMonth, onError, onToast }: Props) {
  const { t, locale } = useI18n();
  const [month, setMonth] = useState(initialMonth);
  const [reportLocale, setReportLocale] = useState<Locale>(locale);
  const [data, setData] = useState<MonthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const frame = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => { if (open) { setMonth(initialMonth); setReportLocale(locale); } }, [open, initialMonth, locale]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    const query = new URLSearchParams({ profileId, month, locale: reportLocale });
    void api<MonthResponse>(`/api/reports/month?${query.toString()}`)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((error) => { if (!cancelled) onError(error instanceof Error ? error.message : t('month.error')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, profileId, month, reportLocale]);

  const save = async (): Promise<void> => {
    if (!data) return;
    if (!data.pdfAvailable) { frame.current?.contentWindow?.print(); return; }
    setSaving(true);
    try {
      const result = await api<{ filename: string; base64: string }>('/api/reports/month/pdf', { method: 'POST', body: { profileId, month, locale: reportLocale } });
      downloadBase64(result.filename, result.base64);
      onToast(t('month.saved', { file: result.filename }));
    } catch (error) { onError(error instanceof Error ? error.message : t('month.error')); }
    finally { setSaving(false); }
  };

  const label = new Intl.DateTimeFormat(locale === 'ro' ? 'ro-RO' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-15T12:00:00Z`));
  const report = data?.report;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="month-report-dialog flex h-[min(820px,calc(100dvh-3rem))] w-[min(860px,calc(100vw-2rem))] flex-col p-5" closeLabel={t('common.close')}>
        <div className="flex flex-wrap items-start gap-3 pr-8">
          <div className="min-w-0 flex-1">
            <DialogTitle>{t('month.title')}</DialogTitle>
            <DialogDescription className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
              {report && report.totalSeconds > 0
                ? t(report.daysWorked === 1 ? 'month.summaryOne' : 'month.summary', { time: formatCompactDuration(report.totalSeconds), days: report.daysWorked })
                : t('month.subtitle')}
            </DialogDescription>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="iconSm" aria-label={t('month.previous')} onClick={() => setMonth((value) => shiftMonth(value, -1))}><ChevronLeft /></Button>
            <span className="month-label min-w-[128px] text-center font-medium capitalize">{label}</span>
            <Button variant="ghost" size="iconSm" aria-label={t('month.next')} onClick={() => setMonth((value) => shiftMonth(value, 1))}><ChevronRight /></Button>
          </div>
        </div>

        <div className="month-preview relative mt-3 min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-white">
          {data && (
            <iframe
              ref={frame}
              title={t('month.previewAria')}
              className="size-full"
              sandbox="allow-modals allow-same-origin"
              srcDoc={data.html}
            />
          )}
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/40">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-border p-0.5" role="radiogroup" aria-label={t('month.language')}>
            {(['en', 'ro'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={reportLocale === value}
                className={reportLocale === value ? 'rounded-[5px] bg-accent px-2 py-0.5 text-[12px] text-foreground' : 'rounded-[5px] px-2 py-0.5 text-[12px] text-muted-foreground hover:text-foreground'}
                onClick={() => setReportLocale(value)}
              >
                {value === 'en' ? 'English' : 'Română'}
              </button>
            ))}
          </div>
          <span className="flex-1 text-[12px] text-faint">{t('month.note')}</span>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.close')}</Button>
          <Button variant="primary" className="month-save" disabled={!data || saving || loading} onClick={() => { void save(); }}>
            {data?.pdfAvailable === false ? <Printer /> : saving ? <Loader2 className="animate-spin" /> : <FileDown />}
            {data?.pdfAvailable === false ? t('month.print') : t('month.savePdf')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
