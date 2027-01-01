import { CheckCircle2, FolderInput, MapPin, Plus, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SourceType } from '../../../contracts.js';
import { api } from '../../api.js';
import { Badge } from '../../components/ui/badge.js';
import { Button } from '../../components/ui/button.js';
import { Checkbox } from '../../components/ui/checkbox.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select.js';
import { useI18n, type TranslationKey } from '../../i18n.js';
import { formatLocal } from '../../time.js';
import { SectionHeader, SubHeading } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

const IMPORT_TYPES = ['activity-csv', 'calendar-csv', 'text', 'claude-code', 'codex', 'opencode', 'github-copilot', 'pi', 'git', 'issue-catalog'];

export function SourcesSection({ state, onChanged, onError, onToast }: SettingsSectionProps) {
  const { t, locale } = useI18n();
  const sourceTypeLabel = (value: string): string => t(`modal.import.${value}` as TranslationKey);
  const sourceLabel = (value: string): string => t(`source.type.${value}` as 'source.type.text');
  const [type, setType] = useState('activity-csv');
  const [locator, setLocator] = useState('');
  const [hidden, setHidden] = useState(false);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<{ available: boolean; summary: string; wouldAccess: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<Array<{ type: SourceType; locator: string; available: boolean; summary: string; wouldAccess: string[] }>>([]);

  useEffect(() => {
    void api<{ candidates: typeof candidates }>(`/api/discover?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => setCandidates(result.candidates)).catch(() => undefined);
  }, [state.profile.id]);

  const runPreview = async (): Promise<void> => {
    try {
      const result = await api<{ available: boolean; summary: string; wouldAccess: string[] }>('/api/preview-import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator },
      });
      setPreview(result);
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.previewError')); }
  };

  const runImport = async (): Promise<void> => {
    if (!consent) { onError(t('modal.consentError')); return; }
    setBusy(true);
    try {
      const result = await api<{ imported?: number; duplicates?: number; quarantined?: number; warnings?: string[] }>('/api/import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator, consent: true, hidden },
      });
      await onChanged();
      onToast(t('modal.importToast', { imported: result.imported ?? 0, duplicates: result.duplicates ?? 0, quarantined: result.quarantined ?? 0 }));
      setPreview(null);
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.importError')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.sources.title')} subtitle={t('settings.sources.subtitle')} />

      <section>
        <SubHeading>{t('settings.sources.connected')}</SubHeading>
        <div className="source-cards grid gap-3">
          {state.sources.length === 0 && <p className="text-[13.5px] text-muted-foreground">{t('modal.noSources')}</p>}
          {state.sources.map((source) => (
            <article key={source.id} className={`source-card rounded-xl border border-border bg-background/40 p-4 ${source.lastError ? 'has-error border-destructive/40' : ''}`}>
              <div className="source-card-head flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground"><FolderInput className="size-4" /></span>
                  <strong className="text-[14.5px] font-semibold">{sourceLabel(source.type)}</strong>
                </div>
                <Badge variant={source.hidden ? 'warning' : source.enabled ? 'success' : 'neutral'}>
                  {source.hidden ? t('modal.source.pinned') : source.enabled ? t('modal.source.enabled') : t('modal.source.disconnected')}
                </Badge>
              </div>
              <p className="mt-2.5 text-[13.5px] text-muted-foreground">
                {source.coverage.records === 1 ? t('settings.advanced.recordOne') : t('settings.advanced.records', { count: source.coverage.records })}
                {source.coverage.first ? ` · ${formatLocal(source.coverage.first, state.profile.timezone, locale)} → ${formatLocal(source.coverage.last ?? source.coverage.first, state.profile.timezone, locale)}` : ` · ${t('modal.source.nothing')}`}
              </p>
              {source.lastError && <p className="error-inline mt-2 text-[13px] text-destructive">{t('modal.source.unreadable', { error: source.lastError })}</p>}
              {source.coverage.warnings.length > 0 && (
                <ul className="source-warnings mt-2 space-y-1 text-[13px] text-warning">
                  {source.coverage.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              )}
              <Disclosure title={t('settings.sources.technical')} className="mt-3 bg-card/60" summaryClassName="px-3 py-2 text-[13px]">
                <div className="space-y-1 text-[12.5px] text-muted-foreground">
                  <code className="block break-all font-mono text-[12px]">{source.locator}</code>
                  <p>{t('modal.source.parser', { version: source.parserVersion, records: source.coverage.records, range: source.coverage.first ? `${formatLocal(source.coverage.first, state.profile.timezone, locale)} → ${formatLocal(source.coverage.last ?? source.coverage.first, state.profile.timezone, locale)}` : t('modal.source.nothing') })}</p>
                </div>
              </Disclosure>
            </article>
          ))}
        </div>
      </section>

      {candidates.length > 0 && (
        <section>
          <SubHeading>{t('settings.sources.suggested')}</SubHeading>
          <div className="discovery-list grid gap-2.5">
            {candidates.map((candidate) => (
              <div key={`${candidate.type}:${candidate.locator}`} className="discovery-row flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/40 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[14px] font-medium">{sourceTypeLabel(candidate.type)}</strong>
                    <Badge variant={candidate.available ? 'success' : 'neutral'} className="gap-1">
                      {candidate.available ? <CheckCircle2 className="size-3" /> : null}
                      {candidate.available ? t('modal.available') : t('modal.notFound')}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{candidate.summary}</p>
                  <details className="mt-1.5">
                    <summary className="text-[12.5px] text-muted-foreground underline-offset-2 hover:underline">{t('common.technicalDetails')}</summary>
                    <code className="mt-1 block break-all font-mono text-[12px] text-muted-foreground">{candidate.locator}</code>
                  </details>
                </div>
                <Button variant="secondary" size="sm" onClick={() => { setType(candidate.type); setLocator(candidate.locator); setPreview(null); setConsent(false); }}>
                  <MapPin />
                  {t('modal.usePath')}
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-border bg-background/40 p-5">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand"><Plus className="size-4" /></span>
          <h3 className="text-[15px] font-semibold">{t('settings.sources.add')}</h3>
        </div>
        <form className="import-form grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void runImport(); }}>
          <div className="grid gap-2">
            <Label htmlFor="source-type">{t('modal.sourceType')}</Label>
            <Select value={type} onValueChange={(value) => { setType(value); setPreview(null); }}>
              <SelectTrigger id="source-type" aria-label={t('modal.sourceType')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {IMPORT_TYPES.map((item) => <SelectItem key={item} value={item}>{sourceTypeLabel(item)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="source-locator">{t('modal.localPath')}</Label>
            <Input id="source-locator" required value={locator} placeholder={t('modal.localPathPlaceholder')} onChange={(event) => { setLocator(event.target.value); setPreview(null); }} />
          </div>
          <div className="inline-check flex items-center gap-2.5">
            <Checkbox id="source-hidden" aria-label={t('modal.pinHidden')} checked={hidden} onCheckedChange={(value) => setHidden(value === true)} />
            <Label htmlFor="source-hidden" className="cursor-pointer text-[13.5px] font-normal text-secondary-foreground">{t('modal.pinHidden')}</Label>
          </div>
          <div className="form-actions flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => { void runPreview(); }}>
              <ShieldCheck />
              {t('modal.previewAccess')}
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>{t('modal.importButton')}</Button>
          </div>
          {preview && (
            <div className="preview-access rounded-xl border border-border bg-card p-4 sm:col-span-2">
              <strong className="text-[14px] font-semibold">{preview.available ? t('modal.readable') : t('modal.unavailable')} — {preview.summary}</strong>
              <p className="mt-2 text-[13px] text-muted-foreground">{t('modal.wouldAccess')}</p>
              <ul className="mt-1.5 space-y-1 pl-5 text-[12.5px] text-muted-foreground">
                {preview.wouldAccess.map((path) => <li key={path}><code className="break-all font-mono">{path}</code></li>)}
              </ul>
            </div>
          )}
          <div className="consent-line flex items-start gap-2.5 sm:col-span-2">
            <Checkbox id="source-consent" aria-label={t('modal.consent')} checked={consent} onCheckedChange={(value) => setConsent(value === true)} className="mt-0.5" />
            <Label htmlFor="source-consent" className="cursor-pointer text-[13.5px] font-normal leading-relaxed text-secondary-foreground">{t('modal.consent')}</Label>
          </div>
        </form>
      </section>
    </div>
  );
}
