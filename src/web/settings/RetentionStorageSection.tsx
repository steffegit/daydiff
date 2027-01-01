import { useEffect, useState } from 'react';
import type { StorageStats } from '../../db/storage.js';
import { api } from '../api.js';
import { useI18n } from '../i18n.js';
import { SettingsCard, SettingsNotice, formatBytes } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

const DEFAULT_CUTOFF = '2026-01-01T00:00:00.000Z';

export function RetentionStorageSection({
  state, settings, updateSettings, onChanged, onPurged, onClose, onError, onToast,
}: SettingsSectionProps) {
  const { t } = useI18n();
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState(settings.retention.cutoff ?? DEFAULT_CUTOFF);
  const [purgeConfirm, setPurgeConfirm] = useState(false);

  useEffect(() => {
    void api<StorageStats>(`/api/storage?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => { setStorage(result); setStorageFailed(false); })
      .catch(() => setStorageFailed(true));
  }, [state.profile.id]);

  useEffect(() => {
    if (settings.retention.cutoff) setBefore(settings.retention.cutoff);
  }, [settings.retention.cutoff]);

  const compact = async (vacuum: boolean): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ before: StorageStats; after: StorageStats }>('/api/storage/compact', {
        method: 'POST', body: { profileId: state.profile.id, vacuum },
      });
      setStorage(result.after);
      onToast(t(vacuum ? 'settings.retention.reclaimToast' : 'settings.retention.tidyToast', {
        before: formatBytes(result.before.totalBytes), after: formatBytes(result.after.totalBytes),
      }));
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.retention.maintenanceFailed'));
    } finally {
      setBusy(false);
    }
  };

  const saveCutoffPreference = async (): Promise<void> => {
    setBusy(true);
    try {
      await updateSettings({ retention: { cutoff: before } });
      onToast(t('settings.retention.preferenceSaved'));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const applyRetention = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ deleted: number }>('/api/retention/delete-before', {
        method: 'POST', body: { profileId: state.profile.id, before },
      });
      await updateSettings({ retention: { cutoff: before } }).catch(() => undefined);
      await onChanged();
      onToast(t('settings.retention.applied', { count: result.deleted }));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.retention.applyFailed'));
    } finally {
      setBusy(false);
    }
  };

  const rebuild = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ sources: number; imported: number }>('/api/profile/rebuild', {
        method: 'POST', body: { profileId: state.profile.id },
      });
      await onChanged();
      onToast(t('settings.retention.rebuilt', { sources: result.sources, imported: result.imported }));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.retention.rebuildFailed'));
    } finally {
      setBusy(false);
    }
  };

  const purge = async (): Promise<void> => {
    setBusy(true);
    try {
      await api('/api/profile/purge', { method: 'POST', body: { profileId: state.profile.id, confirm: true } });
      onClose();
      await onPurged();
      onToast(t('settings.retention.purged'));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.retention.purgeFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.retention.intro')}</p>

      <SettingsCard title={t('settings.retention.usage')}>
        {storageFailed && <SettingsNotice tone="warning">{t('settings.retention.storageError')}</SettingsNotice>}
        {storage && (
          <>
            <div className="settings-stat-grid">
              <div className="settings-stat">
                <span>{t('settings.retention.total')}</span>
                <strong>{formatBytes(storage.totalBytes)}</strong>
              </div>
              <div className="settings-stat">
                <span>{t('settings.retention.database')}</span>
                <strong>{formatBytes(storage.databaseBytes)}</strong>
              </div>
            </div>
            <div className="settings-profile-usage">
              <h4>{t('settings.retention.perProfile')}</h4>
              {storage.profiles.map((profile) => (
                <p key={profile.profileId} className="settings-muted">
                  {t('settings.advanced.profileRow', {
                    id: profile.profileId, evidence: profile.evidence, activities: profile.activities,
                    timeEntries: profile.timeEntries, allocations: profile.allocations, reports: profile.reports,
                    selections: profile.selections, deliveries: profile.jiraDeliveries,
                  })}
                </p>
              ))}
            </div>
          </>
        )}
      </SettingsCard>

      <SettingsCard title={t('settings.retention.maintenance')} description={t('settings.retention.maintenanceHint')}>
        <div className="settings-form-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={() => { void compact(false); }}>
            {t('settings.retention.tidy')}
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => { void compact(true); }}>
            {t('settings.retention.reclaim')}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard title={t('settings.retention.cutoffTitle')} description={t('settings.retention.cutoffNote')}>
        <label className="settings-field">
          <span className="settings-field-label">{t('settings.retention.cutoffLabel')}</span>
          <input value={before} onChange={(event) => setBefore(event.target.value)} />
        </label>
        <div className="settings-form-actions">
          <button type="button" className="secondary-button" disabled={busy || !before.trim()} onClick={() => { void saveCutoffPreference(); }}>
            {t('settings.retention.savePreference')}
          </button>
          <button type="button" className="secondary-button" disabled={busy || !before.trim()} onClick={() => { void applyRetention(); }}>
            {t('settings.retention.apply')}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard title={t('settings.retention.rebuildTitle')} description={t('settings.retention.rebuildNote')}>
        <div className="settings-form-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={() => { void rebuild(); }}>
            {t('settings.retention.rebuild')}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard tone="danger" title={t('settings.retention.purgeTitle')} description={t('settings.retention.purgeNote')}>
        <label className="inline-check">
          <input type="checkbox" checked={purgeConfirm} onChange={(event) => setPurgeConfirm(event.target.checked)} />
          {t('settings.retention.purgeConfirm')}
        </label>
        <div className="settings-form-actions">
          <button type="button" className="danger-button" disabled={!purgeConfirm || busy} onClick={() => { void purge(); }}>
            {t('settings.retention.purge')}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard tone="info" title={t('settings.retention.encryptionTitle')}>
        <p className="settings-muted">{t('settings.retention.encryptionNote')}</p>
      </SettingsCard>
    </div>
  );
}
