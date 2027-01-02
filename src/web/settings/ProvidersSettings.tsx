import { ChevronDown, FolderInput, ShieldCheck, Trash2 } from 'lucide-react';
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
import { Switch } from '../components/ui/switch.js';
import { cn } from '../components/ui/utils.js';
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
  const [open, setOpen] = useState<Record<string, boolean>>({});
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
      <p className="text-[13px] leading-relaxed text-muted-foreground">{t('modal.providersNote')}</p>

      {!providers && <p className="text-[13px] text-muted-foreground">{t('loading.reading')}</p>}
      <div className="provider-grid divide-y divide-border rounded-lg border border-border bg-card">
        {(providers ?? []).map((provider) => {
          const detectionOnly = provider.reader.status === 'detection-only';
          const locator = locatorFor(provider);
          const previewResult = previews[provider.id];
          const cardBusy = busy.endsWith(`:${provider.id}`);
          const sourceErrors = provider.sources.filter((source) => source.lastError);
          const isOpen = Boolean(open[provider.id]);
          return (
            <article key={provider.id} className={cn('provider-card', provider.enabled && 'is-enabled')}>
              <div className="provider-card-head flex items-center gap-3 px-4 py-3">
                <span className={`provider-icon flex size-5 shrink-0 items-center justify-center provider-icon-${provider.brandIconKey}`}>
                  <ProviderIcon providerId={provider.brandIconKey} size={18} />
                </span>
                <div className="provider-card-title min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <strong className="font-medium">{provider.label}</strong>
                    <span className={cn('text-[12px]', provider.available ? 'text-muted-foreground' : 'text-faint')}>
                      {provider.available ? t('providers.available') : t('providers.notFound')}
                    </span>
                  </div>
                  <span className="block truncate text-[12px] text-muted-foreground">{provider.description}</span>
                </div>
                <span className="hidden shrink-0 items-center gap-1.5 text-[12px] text-muted-foreground sm:flex">
                  {provider.sources.length > 0 && <span>{t('providers.sourceConnected', { count: provider.sources.length })}</span>}
                </span>
                <Switch
                  checked={provider.enabled}
                  disabled={cardBusy}
                  aria-label={provider.enabled ? t('providers.disable') : t('providers.enable')}
                  onCheckedChange={() => { void toggleProvider(provider); }}
                />
                <Button
                  variant="ghost"
                  size="iconSm"
                  aria-expanded={isOpen}
                  aria-label={t('providers.details', { provider: provider.label })}
                  onClick={() => setOpen((current) => ({ ...current, [provider.id]: !isOpen }))}
                >
                  <ChevronDown className={cn('transition-transform', isOpen && 'rotate-180')} />
                </Button>
              </div>
              {sourceErrors.map((source) => (
                <p key={source.id} className="error-inline px-4 pb-2 pl-12 text-[12.5px] text-destructive">{source.lastError}</p>
              ))}

              {isOpen && (
                <div className="provider-details grid gap-3 border-t border-border px-4 py-3 pl-12">
                  <div className="provider-tags flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                    <span>{detectionOnly ? t('providers.detectionOnly') : t('providers.localReader')}</span>
                    {provider.consented && <span className="text-success">{t('providers.consentSaved')}</span>}
                    {provider.reader.parserVersion && <span>{t('providers.parserVersion', { version: provider.reader.parserVersion })}</span>}
                  </div>
                  <div className="provider-access">
                    <p className="leading-relaxed text-secondary-foreground">{provider.reader.summary}</p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                      <span className="text-secondary-foreground">{t('providers.whatReaderAccesses')}:</span> {provider.reader.whatWouldBeRead}
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t('providers.cloudUnavailable')}</p>
                  </div>

                  <div className="provider-locations grid gap-1">
                    <span className="text-[12px] text-muted-foreground">{t('providers.candidateLocations')}</span>
                    {provider.candidates.length === 0 && <p className="text-[12.5px] text-faint">{t('providers.noCandidates')}</p>}
                    {provider.candidates.filter((candidate) => candidate.available || locator === candidate.path).map((candidate) => (
                      <button
                        key={candidate.id}
                        type="button"
                        className={cn(
                          'provider-location flex w-full items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left transition-colors',
                          locator === candidate.path ? 'is-selected border-ring' : 'border-border hover:bg-accent',
                        )}
                        onClick={() => setLocators((current) => ({ ...current, [provider.id]: candidate.path }))}
                        title={t('providers.useLocation')}
                        aria-pressed={locator === candidate.path}
                      >
                        <span className={cn('size-3 shrink-0 rounded-full border', locator === candidate.path ? 'border-[4px] border-brand' : 'border-input')} aria-hidden="true" />
                        <span className="provider-location-path min-w-0 flex-1">
                          <code className="block break-all font-mono text-[11.5px] text-secondary-foreground" title={candidate.path}>{candidate.displayPath}</code>
                          <span className="block text-[11.5px] text-muted-foreground">{candidate.label}</span>
                        </span>
                        <span className="provider-location-badges flex shrink-0 flex-col items-end text-[11.5px]">
                          <span className={candidate.available ? 'text-muted-foreground' : 'text-faint'}>{candidate.available ? t('providers.available') : t('providers.notFound')}</span>
                          <span className={candidate.authorized ? 'text-success' : 'text-warning'}>{candidate.authorized ? t('providers.authorized') : t('providers.notAuthorized')}</span>
                        </span>
                      </button>
                    ))}
                    {(() => {
                      const missing = provider.candidates.filter((candidate) => !candidate.available && locator !== candidate.path);
                      if (missing.length === 0) return null;
                      return (
                        <p className="provider-locations-missing text-[11.5px] leading-relaxed text-faint">
                          {t('providers.alsoChecked', { paths: missing.map((candidate) => candidate.displayPath).join(', ') })}
                        </p>
                      );
                    })()}
                  </div>

                  {detectionOnly ? (
                    <div className="provider-manual">
                      <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                        <span className="text-secondary-foreground">{t('providers.manualFallback')}:</span> {provider.reader.manualImport}
                      </p>
                      {onOpenManualImport && (
                        <Button variant="secondary" size="sm" className="mt-2" onClick={onOpenManualImport}>
                          <FolderInput />
                          {t('providers.manualImportAction')}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="provider-actions grid gap-2.5">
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
                        <Button variant="secondary" size="sm" disabled={cardBusy} onClick={() => { void preview(provider); }}>
                          <ShieldCheck />
                          {t('providers.previewAccess')}
                        </Button>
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
                        <div className="preview-access rounded-md border border-border px-3 py-2 text-[12.5px]">
                          <strong className={cn('font-medium', previewResult.available ? 'text-success' : 'text-warning')}>
                            {previewResult.available ? t('providers.previewReadable') : t('providers.previewUnavailable')}: {previewResult.summary}
                          </strong>
                          <p className="mt-1 text-muted-foreground">{t('providers.wouldAccess')}</p>
                          <ul className="mt-0.5 space-y-0.5 pl-4 text-[12px] text-muted-foreground">
                            {previewResult.wouldAccess.map((path) => <li key={path}><code className="break-all font-mono">{path}</code></li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <section className="provider-exclusions rounded-lg border border-border bg-card p-4" aria-labelledby="provider-exclusions-title">
        <h3 id="provider-exclusions-title" className="text-[13px] font-semibold">{t('providers.exclusionsTitle')}</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t('providers.exclusionsNote')}</p>
        <form
          className="provider-exclusion-form mt-4 grid gap-3 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)_auto] sm:items-end"
          onSubmit={(event) => { event.preventDefault(); void addExclusion(); }}
        >
          <div className="grid gap-1.5">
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
          <div className="grid gap-1.5">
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
          <div className="provider-exclusion-list mt-2 divide-y divide-border rounded-md border border-border">
            {exclusions.map((exclusion) => (
              <div key={exclusion.id} className="provider-exclusion-row flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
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
