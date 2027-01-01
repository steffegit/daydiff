import { useEffect, useState } from 'react';
import type { ProfileKind, ProviderId, ProviderStatus } from '../contracts.js';
import { api, fetchProviders, setProviderPreferences } from './api.js';
import { ProviderIcon } from './ProviderIcons.js';
import { LOCALES, useI18n } from './i18n.js';

interface Props {
  onReady: (profileId: string, date?: string) => Promise<void>;
  onError: (message: string) => void;
}

const DAYS = [[1, 'day.mon'], [2, 'day.tue'], [3, 'day.wed'], [4, 'day.thu'], [5, 'day.fri'], [6, 'day.sat'], [0, 'day.sun']] as const;

export function Onboarding({ onReady, onError }: Props) {
  const { t, locale, setLocale } = useI18n();
  const [kind, setKind] = useState<ProfileKind>('work');
  const [name, setName] = useState(t('onboarding.defaultName'));
  const [id, setId] = useState('work');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Bucharest');
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [holidays, setHolidays] = useState('');
  const [clientBoundary, setClientBoundary] = useState('');
  const [root, setRoot] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [noDiacritics, setNoDiacritics] = useState(false);
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [selectedProviders, setSelectedProviders] = useState<Set<ProviderId>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void fetchProviders()
      .then((result) => { if (!cancelled) setProviders(result.providers); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const toggleProvider = (providerId: ProviderId): void => {
    setSelectedProviders((current) => {
      const next = new Set(current);
      if (next.has(providerId)) next.delete(providerId); else next.add(providerId);
      return next;
    });
  };

  const create = async (): Promise<void> => {
    if (!name.trim() || !id.trim()) { onError(t('error.profileRequired')); return; }
    setBusy(true);
    try {
      const profileId = id.trim();
      await api('/api/profiles', {
        method: 'POST', body: {
          id: profileId, name: name.trim(), kind, locale, timezone, workingDays,
          holidays: holidays.split(',').map((value) => value.trim()).filter(Boolean),
          clientBoundary: clientBoundary.trim() || null,
          authorizedRoots: root.trim() ? [root.trim()] : [],
          exclusions: exclusions.split(',').map((value) => value.trim()).filter(Boolean), noDiacritics,
        },
      });
      if (selectedProviders.size > 0) {
        await setProviderPreferences(profileId, [...selectedProviders].map((providerId) => ({ providerId, enabled: true })));
      }
      await onReady(profileId);
    } catch (error) { onError(error instanceof Error ? error.message : t('error.profileCreate')); }
    finally { setBusy(false); }
  };

  const sample = async (): Promise<void> => {
    setBusy(true);
    try {
      await api('/api/demo/seed', { method: 'POST', body: {} });
      await onReady('work', '2027-01-08');
    } catch (error) { onError(error instanceof Error ? error.message : t('error.sample')); }
    finally { setBusy(false); }
  };

  return (
    <main className="onboarding">
      <div className="onboarding-card">
        <section className="onboarding-intro" aria-labelledby="onboarding-title">
          <header className="onboarding-head">
            <div className="onboarding-brand">
              <p className="wordmark">Daydiff</p>
              <p className="step-label">{t('onboarding.eyebrow')}</p>
            </div>
            <h1 id="onboarding-title">{t('onboarding.title')}</h1>
            <p>{t('onboarding.subtitle')}</p>
          </header>

          <section className="onboarding-options" aria-label={t('onboarding.optionsAria')}>
            <button type="button" className="option-card" disabled={busy} onClick={() => { void sample(); }}>
              <strong>{t('onboarding.trySample')}</strong>
              <span>{t('onboarding.trySampleBody')}</span>
            </button>
            <div className="option-card is-static">
              <strong>{t('onboarding.importNotes')}</strong>
              <span>{t('onboarding.importNotesBody')}</span>
            </div>
            <div className="option-card is-static">
              <strong>{t('onboarding.connectSources')}</strong>
              <span>{t('onboarding.connectSourcesBody')}</span>
            </div>
          </section>

          <ul className="onboarding-trust" aria-label={t('onboarding.trustAria')}>
            <li className="onboarding-trust-item">
              <strong>{t('onboarding.localOnly')}</strong>
              <span>{t('onboarding.localOnlyBody')}</span>
            </li>
            <li className="onboarding-trust-item">
              <strong>{t('onboarding.noAccount')}</strong>
              <span>{t('onboarding.noAccountBody')}</span>
            </li>
            <li className="onboarding-trust-item">
              <strong>{t('onboarding.readOnly')}</strong>
              <span>{t('onboarding.readOnlyBody')}</span>
            </li>
          </ul>
        </section>

        <section className="onboarding-panel" aria-labelledby="onboarding-form-title">
          <header className="onboarding-panel-head">
            <h2 id="onboarding-form-title">{t('onboarding.createTitle')}</h2>
            <p>{t('onboarding.createSubtitle')}</p>
          </header>

          <form className="onboarding-form" onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <fieldset className="kind-picker">
              <legend>{t('onboarding.profileType')}</legend>
              {(['work', 'client', 'personal'] as ProfileKind[]).map((value) => (
                <button key={value} type="button" className={`kind-option ${kind === value ? 'is-active' : ''}`} aria-pressed={kind === value} onClick={() => setKind(value)}>
                  {t(value === 'work' ? 'onboarding.kind.work' : value === 'client' ? 'onboarding.kind.client' : 'onboarding.kind.personal')}
                </button>
              ))}
            </fieldset>

            <div className="onboarding-grid">
              <label>{t('onboarding.profileName')}
                <input value={name} onChange={(event) => { setName(event.target.value); if (id === 'work' || id === 'client' || id === 'personal') setId(event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile'); }} />
              </label>
              <label>{t('onboarding.profileId')}
                <input value={id} onChange={(event) => setId(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} />
              </label>
              <label>{t('onboarding.language')}
                <select value={locale} onChange={(event) => setLocale(event.target.value as typeof locale)}>
                  {LOCALES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <label>{t('onboarding.timezone')}
                <input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
              </label>
            </div>

            <fieldset className="onboarding-providers">
              <legend>{t('onboarding.providersTitle')}</legend>
              <p className="micro-copy">{t('onboarding.providersNote')}</p>
              <div className="provider-picker-grid">
                {providers.map((provider) => {
                  const active = selectedProviders.has(provider.id);
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      className={`provider-picker-card ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleProvider(provider.id)}
                    >
                      <span className={`provider-icon provider-icon-${provider.brandIconKey}`}>
                        <ProviderIcon providerId={provider.brandIconKey} size={20} />
                      </span>
                      <span className="provider-picker-copy">
                        <strong>{provider.label}</strong>
                        <span className="micro-copy">
                          {provider.reader.status === 'detection-only' ? t('providers.detectionOnly') : t('providers.localReader')}
                          {' · '}
                          {provider.available ? t('providers.available') : t('providers.notFound')}
                        </span>
                      </span>
                      <span className="provider-picker-check" aria-hidden="true">{active ? '✓' : ''}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <details className="onboarding-advanced">
              <summary>{t('onboarding.defaults')}</summary>
              <div className="onboarding-advanced-body">
                <div className="onboarding-grid">
                  <label>{t('onboarding.clientBoundary')}
                    <input placeholder={t('onboarding.clientBoundaryPlaceholder')} value={clientBoundary} onChange={(event) => setClientBoundary(event.target.value)} />
                  </label>
                  <label>{t('onboarding.root')}
                    <input placeholder={t('onboarding.rootPlaceholder')} value={root} onChange={(event) => setRoot(event.target.value)} />
                  </label>
                  <label>{t('onboarding.holidays')}
                    <input placeholder={t('onboarding.holidaysPlaceholder')} value={holidays} onChange={(event) => setHolidays(event.target.value)} />
                  </label>
                  <label>{t('onboarding.exclusions')}
                    <input placeholder={t('onboarding.exclusionsPlaceholder')} value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
                  </label>
                </div>
                <fieldset className="days-picker">
                  <legend>{t('onboarding.workingDays')}</legend>
                  {DAYS.map(([value, label]) => (
                    <label key={value} className="inline-check">
                      <input type="checkbox" checked={workingDays.includes(value)} onChange={(event) => setWorkingDays((current) => event.target.checked ? [...current, value] : current.filter((day) => day !== value))} /> {t(label)}
                    </label>
                  ))}
                </fieldset>
                <label className="inline-check"><input type="checkbox" checked={noDiacritics} onChange={(event) => setNoDiacritics(event.target.checked)} /> {t('onboarding.noDiacritics')}</label>
              </div>
            </details>

            <div className="form-actions">
              <button type="submit" className="primary-button" disabled={busy}>{t('onboarding.createButton')}</button>
              <span className="micro-copy">{t('onboarding.createNote')}</span>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
