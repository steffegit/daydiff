import { useEffect, useState } from 'react';
import type { StorageStats } from '../../db/storage.js';
import { api } from '../api.js';
import { useI18n } from '../i18n.js';
import { SettingsCard, SettingsDetails, SettingsNotice, formatBytes } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

const APP_VERSION = '0.2.0';

export function AdvancedSection({
  state, settings, onThemeChange, onToast,
}: SettingsSectionProps) {
  const { t } = useI18n();
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api<StorageStats>(`/api/storage?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => { if (active) { setStorage(result); setFailed(false); } })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [state.profile.id]);

  const restoreAppearance = (): void => {
    onThemeChange('dark');
    onToast(t('settings.advanced.defaultsRestored'));
  };

  const autoVacuum = storage
    ? storage.autoVacuum === 2 ? t('modal.autoVacuumIncremental') : storage.autoVacuum === 1 ? t('modal.autoVacuumFull') : t('modal.autoVacuumNone')
    : t('settings.advanced.unknown');

  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.advanced.intro')}</p>
      <SettingsNotice tone="info">{t('settings.advanced.profileIsolation')}</SettingsNotice>

      <SettingsCard title={t('settings.advanced.database')}>
        {loading && <p className="settings-muted">{t('settings.advanced.loadingStorage')}</p>}
        {!loading && failed && <p className="settings-muted">{t('settings.advanced.storageUnavailable')}</p>}
        {storage && (
          <>
            <div className="settings-kv-grid">
              <div className="settings-kv"><span>{t('settings.advanced.storagePath')}</span><strong><code>{storage.path ?? 'memory'}</code></strong></div>
              <div className="settings-kv"><span>{t('modal.totalOnDisk')}</span><strong>{formatBytes(storage.totalBytes)}</strong></div>
              <div className="settings-kv"><span>{t('modal.database')}</span><strong>{formatBytes(storage.databaseBytes)}</strong></div>
              <div className="settings-kv"><span>{t('modal.walShm')}</span><strong>{formatBytes(storage.walBytes)} / {formatBytes(storage.shmBytes)}</strong></div>
              <div className="settings-kv"><span>{t('settings.advanced.journal')}</span><strong>{storage.journalMode} · {storage.synchronous === 1 ? 'NORMAL' : storage.synchronous}</strong></div>
              <div className="settings-kv"><span>{t('settings.advanced.pages')}</span><strong>{storage.pageCount} × {storage.pageSize} B</strong></div>
              <div className="settings-kv"><span>{t('settings.advanced.freePages')}</span><strong>{storage.freelistPages}</strong></div>
              <div className="settings-kv"><span>{t('settings.advanced.autoVacuum')}</span><strong>{autoVacuum}</strong></div>
            </div>
            <SettingsDetails summary={`${t('settings.advanced.profileCounts')} (${storage.profiles.length})`}>
              <ul className="settings-technical-list">
                {storage.profiles.map((profile) => (
                  <li key={profile.profileId}>
                    {t('settings.advanced.profileRow', {
                      id: profile.profileId, evidence: profile.evidence, activities: profile.activities,
                      timeEntries: profile.timeEntries, allocations: profile.allocations, reports: profile.reports,
                      selections: profile.selections, deliveries: profile.jiraDeliveries,
                    })}
                  </li>
                ))}
              </ul>
            </SettingsDetails>
            <SettingsDetails summary={t('modal.tableSizes', { count: storage.tables.length })}>
              <div className="storage-tables">
                {storage.tables.map((table) => (
                  <span key={table.table}>
                    <code>{table.table}</code> {t('settings.advanced.rows', { count: table.rows })}
                    {table.bytes !== null ? ` · ${formatBytes(table.bytes)}` : ''}
                  </span>
                ))}
              </div>
            </SettingsDetails>
            <SettingsDetails summary={t('settings.advanced.notes')}>
              <ul className="storage-notes">
                {storage.notes.map((note) => <li key={note}>{note}</li>)}
              </ul>
            </SettingsDetails>
          </>
        )}
      </SettingsCard>

      <SettingsCard title={t('settings.advanced.settingsJson')} description={t('settings.advanced.settingsJsonHint')}>
        <pre className="settings-json">{JSON.stringify(settings, null, 2)}</pre>
      </SettingsCard>

      <SettingsCard title={t('settings.advanced.appInfo')}>
        <div className="settings-kv-grid">
          <div className="settings-kv"><span>{t('settings.advanced.version')}</span><strong>{APP_VERSION}</strong></div>
          <div className="settings-kv"><span>{t('settings.advanced.schema')}</span><strong>{settings.schemaVersion}</strong></div>
        </div>
        <div className="settings-form-actions">
          <button type="button" className="secondary-button" onClick={restoreAppearance}>
            {t('settings.advanced.restoreDefaults')}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard title={t('settings.advanced.slotIntegration')} description={t('settings.advanced.slotIntegrationBody')}>
        <p className="settings-mono">providers · clientsAndProjects</p>
      </SettingsCard>
    </div>
  );
}
