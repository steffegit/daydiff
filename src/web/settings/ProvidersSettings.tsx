import { FolderInput, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  ProviderPreview, ProviderStatus, ReviewExclusionKind, ReviewState,
} from '../../contracts.js';
import {
  addReviewExclusion, fetchProviders, importProviderSource, previewProviderAccess,
  removeReviewExclusion, setProviderEnabled,
} from '../api.js';
import { Badge } from '../components/ui/badge.js';
import { Button } from '../components/ui/button.js';
import { Checkbox } from '../components/ui/checkbox.js';
import { Input } from '../components/ui/input.js';
import { Label } from '../components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select.js';
import { ProviderIcon } from '../ProviderIcons.js';
import { useI18n, type TranslationKey } from '../i18n.js';

interface Props {
  state: ReviewState;
  onChanged: () => Promise<void>;
  onOpenManualImport?: () => void;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

const EXCLUSION_KINDS: ReviewExclusionKind[] = ['project', 'client', 'thread', 'evidence'];

function uniqueValues(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim() ?? '').filter(Boolean))];
}

export function ProvidersSettings({ state, onChanged, onOpenManualImport, onError, onToast }: Props) {
  const { t } = useI18n();
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [busy, setBusy] = useState('');
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const [previews, setPreviews] = useState<Record<string, ProviderPreview | undefined>>({});
  const [locators, setLocators] = useState<Record<string, string>>({});
  const [exclusionKind, setExclusionKind] = useState<ReviewExclusionKind>('project');
  const [exclusionValue, setExclusionValue] = useState('');
  const [exclusionsBusy, setExclusionsBusy] = useState(false);

  const profileId = state.profile.id;

  const refreshProviders = async (): Promise<void> => {
    const result = await fetchProviders(profileId);
    setProviders(result.providers);
  };

  useEffect(() => {
    let cancelled = false;
    void fetchProviders(profileId)
      .then((result) => { if (!cancelled) setProviders(result.providers); })
      .catch((error: unknown) => { if (!cancelled) onError(error instanceof Error ? error.message : t('providers.preferenceError')); });
    return () => { cancelled = true; };
  }, [profileId]);

  const locatorFor = (provider: ProviderStatus): string =>
    locators[provider.id]
    ?? provider.locator
    ?? provider.candidates.find((candidate) => candidate.available)?.path
    ?? provider.candidates[0]?.path
    ?? '';

  const toggleProvider = async (provider: ProviderStatus): Promise<void> => {
    const nextEnabled = !provider.enabled;
    setBusy(`toggle:${provider.id}`);
    try {
      await setProviderEnabled(profileId, provider.id, nextEnabled, provider.preference?.locator ?? undefined);
      await refreshProviders();
      await onChanged();
      onToast(t(nextEnabled ? 'providers.enabledToast' : 'providers.disabledToast', { provider: provider.label }));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('providers.preferenceError'));
    } finally {
      setBusy('');
    }
  };

  const preview = async (provider: ProviderStatus): Promise<void> => {
    setBusy(`preview:${provider.id}`);
    try {
      const result = await previewProviderAccess(profileId, provider.id, locatorFor(provider));
      setPreviews((current) => ({ ...current, [provider.id]: result }));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('providers.previewError'));
    } finally {
      setBusy('');
    }
  };

  const runImport = async (provider: ProviderStatus): Promise<void> => {
    if (!consents[provider.id]) { onError(t('providers.consentRequired')); return; }
    setBusy(`import:${provider.id}`);
    try {
      const result = await importProviderSource(profileId, provider.id, { consent: true, locator: locatorFor(provider) });
      await refreshProviders();
      await onChanged();
      onToast(t('providers.importToast', {
        imported: result.imported, duplicates: result.duplicates, quarantined: result.quarantined,
      }));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('providers.importError'));
    } finally {
      setBusy('');
    }
  };

  const addExclusion = async (): Promise<void> => {
    const value = exclusionValue.trim();
    if (!value) return;
    setExclusionsBusy(true);
    try {
      await addReviewExclusion(profileId, { kind: exclusionKind, value });
      setExclusionValue('');
      await onChanged();
      onToast(t('providers.exclusionAddedToast'));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('providers.exclusionError'));
    } finally {
      setExclusionsBusy(false);
    }
  };

  const removeExclusion = async (exclusionId: string): Promise<void> => {
    setExclusionsBusy(true);
    try {
      await removeReviewExclusion(profileId, exclusionId);
      await onChanged();
      onToast(t('providers.exclusionRemovedToast'));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('providers.exclusionError'));
    } finally {
      setExclusionsBusy(false);
    }
  };

  const quickOptions = useMemo(() => {
    if (exclusionKind === 'project') return uniqueValues(state.activities.map((activity) => activity.project)).map((value) => ({ value, label: value }));
    if (exclusionKind === 'client') return uniqueValues(state.activities.map((activity) => activity.client)).map((value) => ({ value, label: value }));
    return state.threads.map((evidence) => ({ value: evidence.id, label: evidence.title }));
  }, [exclusionKind, state.activities, state.threads]);

  const exclusions = state.exclusions ?? [];

  return (
    <div className="providers-settings space-y-6">
      <p className="text-[14px] leading-relaxed text-muted-foreground">{t('modal.providersNote')}</p>

      {!providers && <p className="text-[13.5px] text-muted-foreground">{t('loading.reading')}</p>}
      <div className="provider-grid grid gap-3">
        {(providers ?? []).map((provider) => {
          const detectionOnly = provider.reader.status === 'detection-only';
          const locator = locatorFor(provider);
          const previewResult = previews[provider.id];
          const cardBusy = busy.endsWith(`:${provider.id}`);
          const sourceErrors = provider.sources.filter((source) => source.lastError);
          return (
            <article key={provider.id} className={`provider-card flex flex-col rounded-xl border bg-background/40 p-4 ${provider.enabled ? 'is-enabled border-brand-border' : 'border-border'}`}>
              <div className="provider-card-head flex items-start gap-3">
                <span className={`provider-icon flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card provider-icon-${provider.brandIconKey}`}>
                  <ProviderIcon providerId={provider.brandIconKey} size={22} />
                </span>
                <div className="provider-card-title min-w-0 flex-1">
                  <strong className="block text-[15px] font-semibold">{provider.label}</strong>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">{provider.description}</span>
                </div>
                <Badge variant={provider.available ? 'success' : 'neutral'} className="shrink-0">
                  {provider.available ? t('providers.available') : t('providers.notFound')}
                </Badge>
              </div>

              <div className="provider-tags mt-3 flex flex-wrap items-center gap-1.5">
                <Badge variant={detectionOnly ? 'neutral' : 'brand'}>{detectionOnly ? t('providers.detectionOnly') : t('providers.localReader')}</Badge>
                {provider.enabled && <Badge variant="success">{t('providers.enabled')}</Badge>}
                {provider.consented && <Badge variant="success">{t('providers.consentSaved')}</Badge>}
                {provider.reader.parserVersion && <span className="text-[12px] text-muted-foreground">{t('providers.parserVersion', { version: provider.reader.parserVersion })}</span>}
                {provider.sources.length > 0 && <span className="text-[12px] text-muted-foreground">{t('providers.sourceConnected', { count: provider.sources.length })}</span>}
              </div>

              <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{provider.reader.summary}</p>
              <p className="mt-1 text-[12.5px] text-muted-foreground">{t('providers.cloudUnavailable')}</p>

              <div className="provider-access mt-3 rounded-lg border border-border bg-card px-3.5 py-3">
                <strong className="block text-[13px] font-semibold">{t('providers.whatReaderAccesses')}</strong>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{provider.reader.whatWouldBeRead}</p>
              </div>

              <div className="provider-locations mt-3 grid gap-2">
                <strong className="text-[13px] font-semibold">{t('providers.candidateLocations')}</strong>
                {provider.candidates.length === 0 && <p className="text-[13px] text-muted-foreground">{t('providers.noCandidates')}</p>}
                {provider.candidates.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`provider-location flex w-full items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${locator === candidate.path ? 'is-selected border-brand-border bg-brand-soft' : 'border-border bg-card hover:border-input hover:bg-accent'}`}
                    onClick={() => setLocators((current) => ({ ...current, [provider.id]: candidate.path }))}
                    title={t('providers.useLocation')}
                  >
                    <span className="provider-location-path min-w-0 flex-1">
                      <code className="block break-all font-mono text-[11.5px] text-secondary-foreground">{candidate.path}</code>
                      <span className="mt-0.5 block text-[12px] text-muted-foreground">{candidate.label}{locator === candidate.path ? ` · ${t('providers.selectedLocation')}` : ''}</span>
                    </span>
                    <span className="provider-location-badges flex shrink-0 flex-wrap justify-end gap-1">
                      <Badge variant={candidate.available ? 'success' : 'neutral'}>{candidate.available ? t('providers.available') : t('providers.notFound')}</Badge>
                      <Badge variant={candidate.authorized ? 'success' : 'warning'}>{candidate.authorized ? t('providers.authorized') : t('providers.notAuthorized')}</Badge>
                    </span>
                  </button>
                ))}
              </div>

              <div className="provider-actions mt-4 grid gap-2.5 border-t border-border pt-3">
                <div className="provider-action-row flex flex-wrap items-center gap-2">
                  <Button variant={provider.enabled ? 'secondary' : 'primary'} size="sm" disabled={cardBusy} onClick={() => { void toggleProvider(provider); }}>
                    {provider.enabled ? t('providers.disable') : t('providers.enable')}
                  </Button>
                </div>

                {detectionOnly ? (
                  <div className="provider-manual rounded-lg border border-border bg-card px-3.5 py-3">
                    <strong className="text-[13.5px] font-semibold">{t('providers.manualFallback')}</strong>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{provider.reader.manualImport}</p>
                    {onOpenManualImport && (
                      <Button variant="secondary" size="sm" className="mt-2.5" onClick={onOpenManualImport}>
                        <FolderInput />
                        {t('providers.manualImportAction')}
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="provider-action-row flex flex-wrap items-center gap-2">
                      <Button variant="secondary" size="sm" disabled={cardBusy} onClick={() => { void preview(provider); }}>
                        <ShieldCheck />
                        {t('providers.previewAccess')}
                      </Button>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        id={`provider-consent-${provider.id}`}
                        aria-label={t('providers.consentCheckbox')}
                        checked={Boolean(consents[provider.id])}
                        onCheckedChange={(value) => setConsents((current) => ({ ...current, [provider.id]: value === true }))}
                        className="mt-0.5"
                      />
                      <Label htmlFor={`provider-consent-${provider.id}`} className="cursor-pointer text-[13px] font-normal leading-relaxed text-secondary-foreground">
                        {t('providers.consentCheckbox')}
                      </Label>
                    </div>
                    <div className="provider-action-row flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={cardBusy || !consents[provider.id] || !provider.available}
                        onClick={() => { void runImport(provider); }}
                      >
                        {t('providers.importWithConsent')}
                      </Button>
                    </div>
                    {previewResult && (
                      <div className="preview-access rounded-lg border border-border bg-card px-3.5 py-3 text-[13px]">
                        <strong className={previewResult.available ? 'text-success' : 'text-warning'}>
                          {previewResult.available ? t('providers.previewReadable') : t('providers.previewUnavailable')} — {previewResult.summary}
                        </strong>
                        <p className="mt-1.5 text-muted-foreground">{t('providers.wouldAccess')}</p>
                        <ul className="mt-1 space-y-1 pl-5 text-[12px] text-muted-foreground">
                          {previewResult.wouldAccess.map((path) => <li key={path}><code className="break-all font-mono">{path}</code></li>)}
                        </ul>
                      </div>
                    )}
                  </>
                )}

                {sourceErrors.map((source) => (
                  <p key={source.id} className="error-inline text-[13px] text-destructive">{source.lastError}</p>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      <section className="provider-exclusions rounded-xl border border-border bg-background/40 p-4 sm:p-5" aria-labelledby="provider-exclusions-title">
        <h3 id="provider-exclusions-title" className="text-[15px] font-semibold">{t('providers.exclusionsTitle')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('providers.exclusionsNote')}</p>
        <form
          className="provider-exclusion-form mt-4 grid gap-3 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)_auto] sm:items-end"
          onSubmit={(event) => { event.preventDefault(); void addExclusion(); }}
        >
          <div className="grid gap-2">
            <Label htmlFor="provider-exclusion-kind">{t('providers.exclusionKind')}</Label>
            <Select value={exclusionKind} onValueChange={(value) => setExclusionKind(value as ReviewExclusionKind)}>
              <SelectTrigger id="provider-exclusion-kind" aria-label={t('providers.exclusionKind')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXCLUSION_KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>{t(`providers.exclusionKind.${kind}` as TranslationKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="provider-exclusion-value">{t('providers.exclusionValue')}</Label>
            <Input
              id="provider-exclusion-value"
              list="provider-exclusion-suggestions"
              value={exclusionValue}
              placeholder={t('providers.exclusionValuePlaceholder')}
              onChange={(event) => setExclusionValue(event.target.value)}
            />
            <datalist id="provider-exclusion-suggestions">
              {quickOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </datalist>
          </div>
          <Button type="submit" variant="primary" disabled={exclusionsBusy || !exclusionValue.trim()}>
            {t('providers.addExclusion')}
          </Button>
        </form>

        {quickOptions.length > 0 && (
          <div className="provider-quick-exclusions mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[12.5px] text-muted-foreground">{t('providers.quickExclusions')}</span>
            {quickOptions.slice(0, 12).map((option) => (
              <Button key={option.value} variant="ghost" size="sm" className="h-7 px-2 text-[12.5px]" onClick={() => setExclusionValue(option.value)}>
                {option.label}
              </Button>
            ))}
          </div>
        )}

        <strong className="provider-exclusions-heading mt-4 block text-[13px] font-semibold text-secondary-foreground">{t('providers.currentExclusions')}</strong>
        {exclusions.length === 0 && <p className="mt-1 text-[13px] text-muted-foreground">{t('providers.noExclusions')}</p>}
        {exclusions.length > 0 && (
          <div className="provider-exclusion-list mt-2 space-y-2">
            {exclusions.map((exclusion) => (
              <div key={exclusion.id} className="provider-exclusion-row flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-[13.5px]">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant="warning">{t(`providers.exclusionKind.${exclusion.kind}` as TranslationKey)}</Badge>
                  <code className="break-all font-mono text-[12px]">{exclusion.value}</code>
                  {exclusion.providerId && <span className="text-[12px] text-muted-foreground">· {exclusion.providerId}</span>}
                </span>
                <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={exclusionsBusy} onClick={() => { void removeExclusion(exclusion.id); }}>
                  <Trash2 />
                  {t('providers.removeExclusion')}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
