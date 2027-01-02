import { MapPin, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SourceType } from '../../../contracts.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { Checkbox } from '../../components/ui/checkbox.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select.js';
import { useI18n, type TranslationKey } from '../../i18n.js';
import { formatLocal } from '../../time.js';
import { SourceIcon } from '../../shell/SourceIcon.js';
import { cn } from '../../components/ui/utils.js';
import { SectionHeader, SettingsGroup, SubHeading } from '../SectionHeader.js';
import { CalendarFeedsGroup } from './CalendarFeedsGroup.js';
import { ForgesGroup } from './ForgesGroup.js';
import type { SettingsSectionProps } from '../types.js';

const IMPORT_TYPES = ['activity-csv', 'calendar-csv', 'calendar-ics', 'text', 'claude-code', 'codex', 'opencode', 'github-copilot', 'pi', 'cursor', 'gemini-cli', 'aider', 'zed', 'git', 'issue-catalog'];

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

  const range = (first: string | null | undefined, last: string | null | undefined): string => (first
    ? `${formatLocal(first, state.profile.timezone, locale)} → ${formatLocal(last ?? first, state.profile.timezone, locale)}`
    : t('modal.source.nothing'));

  return (
    <div className="space-y-7">
      <SectionHeader title={t('settings.sources.title')} subtitle={t('settings.sources.subtitle')} />

      <section>
        <SubHeading>{t('settings.sources.connected')}</SubHeading>
        {state.sources.length === 0
          ? <p className="text-muted-foreground">{t('modal.noSources')}</p>
          : (
            <SettingsGroup className="source-cards">
              {state.sources.map((source) => {
                const status = source.lastError ? 'error' : source.hidden ? 'pinned' : source.enabled ? 'ready' : 'off';
                return (
                  <article key={source.id} className={cn('source-card px-4 py-3', source.lastError && 'has-error')}>
                    <div className="flex items-center gap-3">
                      <SourceIcon type={source.type} className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <strong className="font-medium">{sourceLabel(source.type)}</strong>
                        <p className="truncate text-[12px] text-muted-foreground">
                          {source.coverage.records === 1 ? t('settings.advanced.recordOne') : t('settings.advanced.records', { count: source.coverage.records })}
                          {' · '}{range(source.coverage.first, source.coverage.last)}
                        </p>
                      </div>
                      <span className={cn(
                        'flex shrink-0 items-center gap-1.5 text-[12px]',
                        status === 'error' ? 'text-destructive' : status === 'pinned' ? 'text-warning' : status === 'ready' ? 'text-muted-foreground' : 'text-faint',
                      )}>
                        <span className={cn('size-1.5 rounded-full', status === 'error' ? 'bg-destructive' : status === 'pinned' ? 'bg-warning' : status === 'ready' ? 'bg-success' : 'bg-faint')} aria-hidden="true" />
                        {source.hidden ? t('modal.source.pinned') : source.enabled ? t('modal.source.enabled') : t('modal.source.disconnected')}
                      </span>
                    </div>
                    {source.lastError && <p className="error-inline mt-1.5 pl-7 text-[12.5px] text-destructive">{t('modal.source.unreadable', { error: source.lastError })}</p>}
                    {source.coverage.warnings.length > 0 && (
                      <ul className="source-warnings mt-1.5 space-y-0.5 pl-7 text-[12.5px] text-warning">
                        {source.coverage.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                      </ul>
                    )}
                    <Disclosure title={t('settings.sources.technical')} className="ml-7 mt-1.5 border-0 bg-transparent" summaryClassName="px-0 py-1 text-[12px] text-faint" contentClassName="px-0 pb-1">
                      <div className="space-y-1 pb-1 text-[12px] text-muted-foreground">
                        <code className="block break-all font-mono text-[11.5px]">{source.locator}</code>
                        <p>{t('modal.source.parser', { version: source.parserVersion, records: source.coverage.records, range: range(source.coverage.first, source.coverage.last) })}</p>
                      </div>
                    </Disclosure>
                  </article>
                );
              })}
            </SettingsGroup>
          )}
      </section>

      <CalendarFeedsGroup profileId={state.profile.id} timezone={state.profile.timezone} onChanged={() => onChanged()} onError={onError} onToast={onToast} />
      <ForgesGroup profileId={state.profile.id} onChanged={() => onChanged()} onError={onError} onToast={onToast} />

      {candidates.length > 0 && (
        <section>
          <SubHeading>{t('settings.sources.suggested')}</SubHeading>
          <SettingsGroup className="discovery-list">
            {candidates.map((candidate) => (
              <div key={`${candidate.type}:${candidate.locator}`} className="discovery-row flex flex-wrap items-center gap-3 px-4 py-3">
                <SourceIcon type={candidate.type} className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="font-medium">{sourceTypeLabel(candidate.type)}</strong>
                    <span className={cn('text-[12px]', candidate.available ? 'text-success' : 'text-faint')}>
                      {candidate.available ? t('modal.available') : t('modal.notFound')}
                    </span>
                  </div>
                  <p className="text-[12px] leading-relaxed text-muted-foreground">{candidate.summary}</p>
                  <details className="mt-0.5">
                    <summary className="cursor-pointer text-[12px] text-faint hover:text-muted-foreground">{t('common.technicalDetails')}</summary>
                    <code className="mt-1 block break-all font-mono text-[11.5px] text-muted-foreground">{candidate.locator}</code>
                  </details>
                </div>
                <Button variant="secondary" size="sm" onClick={() => { setType(candidate.type); setLocator(candidate.locator); setPreview(null); setConsent(false); }}>
                  <MapPin />
                  {t('modal.usePath')}
                </Button>
              </div>
            ))}
          </SettingsGroup>
        </section>
      )}

      <section>
        <SubHeading>{t('settings.sources.add')}</SubHeading>
        <form className="import-form grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-[200px_1fr]" onSubmit={(event) => { event.preventDefault(); void runImport(); }}>
          <div className="grid gap-1.5">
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
          <div className="grid gap-1.5">
            <Label htmlFor="source-locator">{t('modal.localPath')}</Label>
            <Input id="source-locator" required value={locator} placeholder={t('modal.localPathPlaceholder')} onChange={(event) => { setLocator(event.target.value); setPreview(null); }} />
          </div>
          {preview && (
            <div className="preview-access rounded-md border border-border p-3 sm:col-span-2">
              <strong className="font-medium">{preview.available ? t('modal.readable') : t('modal.unavailable')}: {preview.summary}</strong>
              <p className="mt-1.5 text-[12.5px] text-muted-foreground">{t('modal.wouldAccess')}</p>
              <ul className="mt-1 space-y-0.5 pl-4 text-[12px] text-muted-foreground">
                {preview.wouldAccess.map((path) => <li key={path}><code className="break-all font-mono">{path}</code></li>)}
              </ul>
            </div>
          )}
          <div className="grid gap-2 sm:col-span-2">
            <div className="inline-check flex items-center gap-2.5">
              <Checkbox id="source-hidden" aria-label={t('modal.pinHidden')} checked={hidden} onCheckedChange={(value) => setHidden(value === true)} />
              <Label htmlFor="source-hidden" className="cursor-pointer text-[13px] font-normal text-secondary-foreground">{t('modal.pinHidden')}</Label>
            </div>
            <div className="consent-line flex items-start gap-2.5">
              <Checkbox id="source-consent" aria-label={t('modal.consent')} checked={consent} onCheckedChange={(value) => setConsent(value === true)} className="mt-0.5" />
              <Label htmlFor="source-consent" className="cursor-pointer text-[13px] font-normal leading-relaxed text-secondary-foreground">{t('modal.consent')}</Label>
            </div>
          </div>
          <div className="form-actions flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3 sm:col-span-2">
            <Button variant="secondary" onClick={() => { void runPreview(); }}>
              <ShieldCheck />
              {t('modal.previewAccess')}
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>{t('modal.importButton')}</Button>
          </div>
        </form>
      </section>
    </div>
  );
}
