import { useEffect, useState } from 'react';
import type { SourceType } from '../../contracts.js';
import { api } from '../api.js';
import { useI18n, type TranslationKey } from '../i18n.js';
import { formatLocal } from '../time.js';
import { SettingsCard, SettingsDetails, SettingsNotice } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

const IMPORT_TYPES: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: 'activity-csv', labelKey: 'modal.import.activity-csv' },
  { value: 'calendar-csv', labelKey: 'modal.import.calendar-csv' },
  { value: 'text', labelKey: 'modal.import.text' },
  { value: 'claude-code', labelKey: 'modal.import.claude-code' },
  { value: 'codex', labelKey: 'modal.import.codex' },
  { value: 'opencode', labelKey: 'modal.import.opencode' },
  { value: 'github-copilot', labelKey: 'modal.import.github-copilot' },
  { value: 'pi', labelKey: 'modal.import.pi' },
  { value: 'git', labelKey: 'modal.import.git' },
  { value: 'issue-catalog', labelKey: 'modal.import.issue-catalog' },
];

const KNOWN_SOURCE_LABELS: Record<string, TranslationKey> = {
  'activity-csv': 'modal.import.activity-csv',
  'calendar-csv': 'modal.import.calendar-csv',
  text: 'modal.import.text',
  'claude-code': 'modal.import.claude-code',
  codex: 'modal.import.codex',
  opencode: 'modal.import.opencode',
  'github-copilot': 'modal.import.github-copilot',
  pi: 'modal.import.pi',
  git: 'modal.import.git',
  'issue-catalog': 'modal.import.issue-catalog',
  manual: 'modal.import.manual',
};

interface Candidate {
  type: SourceType;
  locator: string;
  available: boolean;
  summary: string;
  wouldAccess: string[];
}

export function SourcesSection({ state, onChanged, onError, onToast }: SettingsSectionProps) {
  const { t, locale } = useI18n();
  const [type, setType] = useState('activity-csv');
  const [locator, setLocator] = useState('');
  const [hidden, setHidden] = useState(false);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<{ available: boolean; summary: string; wouldAccess: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);

  useEffect(() => {
    void api<{ candidates: Candidate[] }>(`/api/discover?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => setCandidates(result.candidates))
      .catch(() => undefined);
  }, [state.profile.id]);

  const sourceTypeLabel = (value: string): string => {
    const key = KNOWN_SOURCE_LABELS[value];
    return key ? t(key) : value;
  };

  const runPreview = async (): Promise<void> => {
    try {
      const result = await api<{ available: boolean; summary: string; wouldAccess: string[] }>('/api/preview-import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator },
      });
      setPreview(result);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.sources.previewFailed'));
    }
  };

  const runImport = async (): Promise<void> => {
    if (!consent) { onError(t('settings.sources.consentRequired')); return; }
    setBusy(true);
    try {
      const result = await api<{ imported?: number; duplicates?: number; quarantined?: number; warnings?: string[] }>('/api/import', {
        method: 'POST', body: { profileId: state.profile.id, type, locator, consent: true, hidden },
      });
      await onChanged();
      onToast(t('settings.sources.imported', {
        imported: result.imported ?? 0, duplicates: result.duplicates ?? 0, quarantined: result.quarantined ?? 0,
      }));
      setPreview(null);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.sources.importFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.sources.intro')}</p>

      <SettingsCard title={t('settings.sources.connected')}>
        {state.sources.length === 0 && <p className="settings-muted">{t('settings.sources.empty')}</p>}
        <div className="settings-source-grid">
          {state.sources.map((source) => {
            const range = source.coverage.first
              ? `${formatLocal(source.coverage.first, state.profile.timezone, locale)} → ${formatLocal(source.coverage.last ?? source.coverage.first, state.profile.timezone, locale)}`
              : t('modal.source.nothing');
            return (
              <article key={source.id} className={`settings-source-card ${source.lastError ? 'has-error' : ''}`}>
                <div className="settings-source-head">
                  <strong>{sourceTypeLabel(source.type)}</strong>
                  <span className={`state-badge ${source.hidden ? 'is-pinned' : source.enabled ? 'is-ok' : 'is-off'}`}>
                    {source.hidden ? t('modal.source.pinned') : source.enabled ? t('modal.source.enabled') : t('modal.source.disconnected')}
                  </span>
                </div>
                <p className="settings-source-summary">
                  {t('settings.sources.summary', { records: source.coverage.records, range })}
                </p>
                {source.lastError && <p className="error-inline">{t('modal.source.unreadable', { error: source.lastError })}</p>}
                {source.coverage.warnings.length > 0 && (
                  <ul className="source-warnings">{source.coverage.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
                )}
                <SettingsDetails summary={t('settings.sources.details')}>
                  <p className="settings-mono">{t('settings.sources.parser', { version: source.parserVersion, locator: source.locator })}</p>
                </SettingsDetails>
              </article>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard title={t('settings.sources.add')}>
        {candidates.length > 0 && (
          <div className="settings-discovery">
            <h4>{t('settings.sources.onThisComputer')}</h4>
            <div className="settings-discovery-list">
              {candidates.map((candidate) => (
                <div key={`${candidate.type}:${candidate.locator}`} className="settings-discovery-row">
                  <div>
                    <strong>{sourceTypeLabel(candidate.type)}</strong>
                    <span className={`settings-pill ${candidate.available ? 'is-ok' : ''}`}>
                      {candidate.available ? t('settings.sources.available') : t('settings.sources.notFound')}
                    </span>
                    <p>{candidate.summary}</p>
                    <code className="settings-path">{candidate.locator}</code>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => { setType(candidate.type); setLocator(candidate.locator); setPreview(null); setConsent(false); }}
                  >
                    {t('settings.sources.usePath')}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form className="settings-import-form" onSubmit={(event) => { event.preventDefault(); void runImport(); }}>
          <label className="settings-field">
            <span className="settings-field-label">{t('settings.sources.what')}</span>
            <select value={type} onChange={(event) => { setType(event.target.value); setPreview(null); }}>
              {IMPORT_TYPES.map((item) => <option key={item.value} value={item.value}>{t(item.labelKey)}</option>)}
            </select>
          </label>
          <label className="settings-field settings-span-2">
            <span className="settings-field-label">{t('settings.sources.location')}</span>
            <input
              required
              value={locator}
              placeholder={t('settings.sources.locationPlaceholder')}
              onChange={(event) => { setLocator(event.target.value); setPreview(null); }}
            />
            <span className="settings-field-hint">{t('settings.sources.locationHint')}</span>
          </label>
          <label className="inline-check settings-span-2">
            <input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.target.checked)} />
            {t('settings.sources.keepHidden')}
          </label>
          <div className="settings-form-actions settings-span-2">
            <button type="button" className="secondary-button" onClick={() => { void runPreview(); }}>
              {t('settings.sources.checkAccess')}
            </button>
            <button type="submit" className="primary-button" disabled={busy}>
              {t('settings.sources.import')}
            </button>
          </div>
          {preview && (
            <SettingsNotice tone={preview.available ? 'info' : 'warning'} title={`${preview.available ? t('settings.sources.readable') : t('settings.sources.unavailable')} — ${preview.summary}`}>
              <p>{t('settings.sources.wouldRead')}</p>
              <ul className="settings-path-list">{preview.wouldAccess.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
            </SettingsNotice>
          )}
          <label className="inline-check settings-span-2 settings-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            {t('settings.sources.consent')}
          </label>
        </form>
      </SettingsCard>
    </div>
  );
}
