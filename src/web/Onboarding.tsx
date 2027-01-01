import { useEffect, useState } from 'react';
import { WORK_ROLES, type ProfileKind, type ProviderId, type ProviderStatus, type WorkMode } from '../contracts.js';
import { api, fetchProviders, setProviderPreferences } from './api.js';
import { ProviderIcon } from './ProviderIcons.js';
import { LOCALES, useI18n, type TranslationKey } from './i18n.js';

interface Props {
  onReady: (profileId: string, date?: string) => Promise<void>;
  onError: (message: string) => void;
}

interface SetupRow {
  id: number;
  client: string;
  project: string;
  role: string;
}

const DAYS = [[1, 'day.mon'], [2, 'day.tue'], [3, 'day.wed'], [4, 'day.thu'], [5, 'day.fri'], [6, 'day.sat'], [0, 'day.sun']] as const;
const WORK_MODES: WorkMode[] = ['company_employee', 'outsourcing', 'personal'];

function kindForMode(mode: WorkMode): ProfileKind {
  return mode === 'outsourcing' ? 'client' : mode === 'personal' ? 'personal' : 'work';
}

export function Onboarding({ onReady, onError }: Props) {
  const { t, locale, setLocale } = useI18n();
  const [workMode, setWorkMode] = useState<WorkMode>('company_employee');
  const [name, setName] = useState(t('onboarding.defaultName'));
  const [id, setId] = useState('work');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Bucharest');
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [holidays, setHolidays] = useState('');
  const [clientBoundary, setClientBoundary] = useState('');
  const [root, setRoot] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [noDiacritics, setNoDiacritics] = useState(false);
  const [rows, setRows] = useState<SetupRow[]>([{ id: 1, client: '', project: '', role: '' }]);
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

  const chooseMode = (mode: WorkMode): void => {
    setWorkMode(mode);
    if (id === 'work' || id === 'client' || id === 'personal') setId(kindForMode(mode));
    if (mode === 'outsourcing' && rows.length === 0) setRows([{ id: 1, client: '', project: '', role: '' }]);
  };

  const addRow = (): void => {
    setRows((current) => [...current, { id: (current.at(-1)?.id ?? 0) + 1, client: '', project: '', role: '' }]);
  };

  const removeRow = (rowId: number): void => {
    setRows((current) => current.length <= 1 ? current.map((row) => row.id === rowId ? { ...row, client: '', project: '', role: '' } : row) : current.filter((row) => row.id !== rowId));
  };

  const updateRow = (rowId: number, changes: Partial<Omit<SetupRow, 'id'>>): void => {
    setRows((current) => current.map((row) => row.id === rowId ? { ...row, ...changes } : row));
  };

  const create = async (skipSetup = false): Promise<void> => {
    if (!name.trim() || !id.trim()) { onError(t('error.profileRequired')); return; }
    setBusy(true);
    try {
      const profileId = id.trim();
      await api('/api/profiles', {
        method: 'POST', body: {
          id: profileId, name: name.trim(), kind: kindForMode(workMode), workMode, locale, timezone, workingDays,
          holidays: holidays.split(',').map((value) => value.trim()).filter(Boolean),
          clientBoundary: clientBoundary.trim() || null,
          authorizedRoots: root.trim() ? [root.trim()] : [],
          exclusions: exclusions.split(',').map((value) => value.trim()).filter(Boolean), noDiacritics,
        },
      });
      if (!skipSetup) {
        const clientIds = new Map<string, string>();
        for (const row of rows) {
          const clientName = row.client.trim();
          const projectName = row.project.trim();
          if (!clientName && !projectName) continue;
          let clientId: string | null = null;
          if (clientName) {
            const key = clientName.toLowerCase();
            const cached = clientIds.get(key);
            if (cached) clientId = cached;
            else {
              const created = await api<{ id: string }>('/api/clients', { method: 'POST', body: { profileId, name: clientName } });
              clientId = created.id;
              clientIds.set(key, created.id);
            }
          }
          if (projectName) {
            await api('/api/projects', {
              method: 'POST', body: { profileId, name: projectName, clientId, role: row.role || null },
            });
          }
        }
      }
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

  const roleLabel = (role: string): string => {
    const key = `work.role.${role}` as TranslationKey;
    const translated = t(key);
    return translated === key ? role : translated;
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

          <form className="onboarding-form" onSubmit={(event) => { event.preventDefault(); void create(false); }}>
            <fieldset className="kind-picker work-mode-picker">
              <legend>{t('onboarding.workModeTitle')}</legend>
              <p className="micro-copy">{t('onboarding.workModeSubtitle')}</p>
              <div className="work-mode-cards">
                {WORK_MODES.map((mode) => (
                  <button key={mode} type="button" className={`work-mode-card ${workMode === mode ? 'is-active' : ''}`}
                    aria-pressed={workMode === mode} onClick={() => chooseMode(mode)}>
                    <strong>{t(`onboarding.workMode.${mode}` as TranslationKey)}</strong>
                    <span>{t(`onboarding.workMode.${mode}Body` as TranslationKey)}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <section className="work-setup" aria-labelledby="work-setup-title">
              <div className="onboarding-panel-head">
                <h3 id="work-setup-title">{t('onboarding.workSetupTitle')}</h3>
                <p>{t('onboarding.workSetupSubtitle')}</p>
              </div>
              <div className="work-setup-list">
                {rows.map((row) => (
                  <div className="work-setup-row" key={row.id}>
                    <label>{workMode === 'outsourcing' ? t('onboarding.workSetupClient') : t('work.clientOptional')}
                      <input value={row.client} placeholder={t('onboarding.clientPlaceholder')}
                        onChange={(event) => updateRow(row.id, { client: event.target.value })} />
                    </label>
                    <label>{t('onboarding.workSetupProject')}
                      <input value={row.project} placeholder={t('onboarding.projectPlaceholder')}
                        onChange={(event) => updateRow(row.id, { project: event.target.value })} />
                    </label>
                    <label>{t('onboarding.workSetupRole')}
                      <select value={row.role} onChange={(event) => updateRow(row.id, { role: event.target.value })}>
                        <option value="">{t('work.noRole')}</option>
                        {WORK_ROLES.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                      </select>
                    </label>
                    <button type="button" className="text-button" onClick={() => removeRow(row.id)}>{t('onboarding.removeRow')}</button>
                  </div>
                ))}
              </div>
              <div className="work-setup-actions">
                <button type="button" className="text-button" onClick={addRow}>{t('onboarding.addProjectRow')}</button>
              </div>
            </section>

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
              <button type="button" className="text-button" disabled={busy} onClick={() => { void create(true); }}>{t('onboarding.skipSetup')}</button>
              <span className="micro-copy">{t('onboarding.createNote')}</span>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
