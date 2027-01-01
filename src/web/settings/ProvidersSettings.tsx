import { useEffect, useMemo, useState } from 'react';
import type {
  ProviderPreview, ProviderStatus, ReviewExclusionKind, ReviewState,
} from '../../contracts.js';
import {
  addReviewExclusion, fetchProviders, importProviderSource, previewProviderAccess,
  removeReviewExclusion, setProviderEnabled,
} from '../api.js';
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
    if (exclusionKind === 'thread') return state.threads.map((evidence) => ({ value: evidence.id, label: evidence.title }));
    return state.threads.map((evidence) => ({ value: evidence.id, label: evidence.title }));
  }, [exclusionKind, state.activities, state.threads]);

  const exclusions = state.exclusions ?? [];

  return (
    <div className="modal-body providers-settings">
      <h3>{t('modal.providersTitle')}</h3>
      <p className="micro-copy">{t('modal.providersNote')}</p>

      {!providers && <p className="micro-copy">{t('loading.reading')}</p>}
      <div className="provider-grid">
        {(providers ?? []).map((provider) => {
          const detectionOnly = provider.reader.status === 'detection-only';
          const locator = locatorFor(provider);
          const previewResult = previews[provider.id];
          const cardBusy = busy.endsWith(`:${provider.id}`);
          const sourceErrors = provider.sources.filter((source) => source.lastError);
          return (
            <article key={provider.id} className={`provider-card ${provider.enabled ? 'is-enabled' : ''}`}>
              <div className="provider-card-head">
                <span className={`provider-icon provider-icon-${provider.brandIconKey}`}>
                  <ProviderIcon providerId={provider.brandIconKey} size={22} />
                </span>
                <div className="provider-card-title">
                  <strong>{provider.label}</strong>
                  <span className="micro-copy">{provider.description}</span>
                </div>
                <span className={`state-badge ${provider.available ? 'is-ok' : 'is-off'}`}>
                  {provider.available ? t('providers.available') : t('providers.notFound')}
                </span>
              </div>

              <div className="provider-tags">
                <span className={`state-badge ${detectionOnly ? 'is-off' : 'is-ok'}`}>
                  {detectionOnly ? t('providers.detectionOnly') : t('providers.localReader')}
                </span>
                {provider.enabled && <span className="state-badge is-ok">{t('providers.enabled')}</span>}
                {provider.consented && <span className="state-badge is-ok">{t('providers.consentSaved')}</span>}
                {provider.reader.parserVersion && <span className="micro-copy">{t('providers.parserVersion', { version: provider.reader.parserVersion })}</span>}
                {provider.sources.length > 0 && <span className="micro-copy">{t('providers.sourceConnected', { count: provider.sources.length })}</span>}
              </div>

              <p className="micro-copy">{provider.reader.summary}</p>
              <p className="micro-copy">{t('providers.cloudUnavailable')}</p>

              <div className="provider-access">
                <strong>{t('providers.whatReaderAccesses')}</strong>
                <p>{provider.reader.whatWouldBeRead}</p>
              </div>

              <div className="provider-locations">
                <strong>{t('providers.candidateLocations')}</strong>
                {provider.candidates.length === 0 && <p className="micro-copy">{t('providers.noCandidates')}</p>}
                {provider.candidates.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`provider-location ${locator === candidate.path ? 'is-selected' : ''}`}
                    onClick={() => setLocators((current) => ({ ...current, [provider.id]: candidate.path }))}
                    title={t('providers.useLocation')}
                  >
                    <span className="provider-location-path">
                      <code>{candidate.path}</code>
                      <span className="micro-copy">{candidate.label}{locator === candidate.path ? ` · ${t('providers.selectedLocation')}` : ''}</span>
                    </span>
                    <span className="provider-location-badges">
                      <span className={`state-badge ${candidate.available ? 'is-ok' : 'is-off'}`}>
                        {candidate.available ? t('providers.available') : t('providers.notFound')}
                      </span>
                      <span className={`state-badge ${candidate.authorized ? 'is-ok' : 'is-off'}`}>
                        {candidate.authorized ? t('providers.authorized') : t('providers.notAuthorized')}
                      </span>
                    </span>
                  </button>
                ))}
              </div>

              <div className="provider-actions">
                <div className="provider-action-row">
                  <button type="button" className="secondary-button compact" disabled={cardBusy} onClick={() => { void toggleProvider(provider); }}>
                    {provider.enabled ? t('providers.disable') : t('providers.enable')}
                  </button>
                </div>

                {detectionOnly ? (
                  <div className="provider-manual">
                    <strong>{t('providers.manualFallback')}</strong>
                    <p className="micro-copy">{provider.reader.manualImport}</p>
                    {onOpenManualImport && (
                      <button type="button" className="secondary-button compact" onClick={onOpenManualImport}>{t('providers.manualImportAction')}</button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="provider-action-row">
                      <button type="button" className="secondary-button compact" disabled={cardBusy} onClick={() => { void preview(provider); }}>
                        {t('providers.previewAccess')}
                      </button>
                    </div>
                    <label className="inline-check">
                      <input
                        type="checkbox"
                        checked={Boolean(consents[provider.id])}
                        onChange={(event) => setConsents((current) => ({ ...current, [provider.id]: event.target.checked }))}
                      />
                      {t('providers.consentCheckbox')}
                    </label>
                    <div className="provider-action-row">
                      <button
                        type="button"
                        className="primary-button compact"
                        disabled={cardBusy || !consents[provider.id] || !provider.available}
                        onClick={() => { void runImport(provider); }}
                      >
                        {t('providers.importWithConsent')}
                      </button>
                    </div>
                    {previewResult && (
                      <div className="preview-access">
                        <strong>
                          {previewResult.available ? t('providers.previewReadable') : t('providers.previewUnavailable')} — {previewResult.summary}
                        </strong>
                        <p>{t('providers.wouldAccess')}</p>
                        <ul>{previewResult.wouldAccess.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
                      </div>
                    )}
                  </>
                )}

                {sourceErrors.map((source) => (
                  <p key={source.id} className="error-inline">{source.lastError}</p>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      <section className="provider-exclusions" aria-labelledby="provider-exclusions-title">
        <h3 id="provider-exclusions-title">{t('providers.exclusionsTitle')}</h3>
        <p className="micro-copy">{t('providers.exclusionsNote')}</p>
        <form
          className="provider-exclusion-form"
          onSubmit={(event) => { event.preventDefault(); void addExclusion(); }}
        >
          <label>{t('providers.exclusionKind')}
            <select value={exclusionKind} onChange={(event) => setExclusionKind(event.target.value as ReviewExclusionKind)}>
              {EXCLUSION_KINDS.map((kind) => (
                <option key={kind} value={kind}>{t(`providers.exclusionKind.${kind}` as TranslationKey)}</option>
              ))}
            </select>
          </label>
          <label className="span-2">{t('providers.exclusionValue')}
            <input
              list="provider-exclusion-suggestions"
              value={exclusionValue}
              placeholder={t('providers.exclusionValuePlaceholder')}
              onChange={(event) => setExclusionValue(event.target.value)}
            />
          </label>
          <datalist id="provider-exclusion-suggestions">
            {quickOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </datalist>
          <button type="submit" className="primary-button compact" disabled={exclusionsBusy || !exclusionValue.trim()}>
            {t('providers.addExclusion')}
          </button>
        </form>

        {quickOptions.length > 0 && (
          <div className="provider-quick-exclusions">
            <span className="micro-copy">{t('providers.quickExclusions')}</span>
            {quickOptions.slice(0, 12).map((option) => (
              <button key={option.value} type="button" className="text-button" onClick={() => setExclusionValue(option.value)}>
                {option.label}
              </button>
            ))}
          </div>
        )}

        <strong className="provider-exclusions-heading">{t('providers.currentExclusions')}</strong>
        {exclusions.length === 0 && <p className="micro-copy">{t('providers.noExclusions')}</p>}
        {exclusions.length > 0 && (
          <div className="provider-exclusion-list">
            {exclusions.map((exclusion) => (
              <div key={exclusion.id} className="provider-exclusion-row">
                <span>
                  <span className="state-badge is-pinned">{t(`providers.exclusionKind.${exclusion.kind}` as TranslationKey)}</span>{' '}
                  <code>{exclusion.value}</code>
                  {exclusion.providerId && <span className="micro-copy"> · {exclusion.providerId}</span>}
                </span>
                <button
                  type="button"
                  className="text-button danger"
                  disabled={exclusionsBusy}
                  onClick={() => { void removeExclusion(exclusion.id); }}
                >
                  {t('providers.removeExclusion')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
