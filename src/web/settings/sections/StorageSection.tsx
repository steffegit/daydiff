import { AlertTriangle, Database, HardDrive, Lock, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StorageStats } from '../../../db/storage.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { Checkbox } from '../../components/ui/checkbox.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { Input } from '../../components/ui/input.js';
import { Label } from '../../components/ui/label.js';
import { useI18n } from '../../i18n.js';
import { SectionHeader } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function StorageSection({ state, settings, updateSettings, onClose, onChanged, onPurged, onError, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState(settings.retention.cutoff ?? '2026-01-01T00:00:00.000Z');
  const [purgeConfirm, setPurgeConfirm] = useState(false);

  useEffect(() => {
    void api<StorageStats>(`/api/storage?profileId=${encodeURIComponent(state.profile.id)}`).then(setStorage).catch(() => undefined);
  }, [state.profile.id]);

  useEffect(() => {
    if (settings.retention.cutoff) setBefore(settings.retention.cutoff);
  }, [settings.retention.cutoff]);

  const saveCutoffPreference = async (): Promise<void> => {
    setBusy(true);
    try {
      await updateSettings({ retention: { cutoff: before } });
      onToast(t('settings.retention.preferenceSaved'));
    } catch (error) { onError(error instanceof Error ? error.message : t('settings.saveError')); }
    finally { setBusy(false); }
  };

  const compact = async (vacuum: boolean): Promise<void> => {
    setBusy(true);
    try {
      const result = await api<{ before: StorageStats; after: StorageStats }>('/api/storage/compact', { method: 'POST', body: { profileId: state.profile.id, vacuum } });
      setStorage(result.after);
      onToast(t(vacuum ? 'modal.vacuumedToast' : 'modal.optimizedToast', { before: formatBytes(result.before.totalBytes), after: formatBytes(result.after.totalBytes) }));
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.storageError')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.storage.title')} subtitle={t('settings.storage.subtitle')} />

      {storage && (
        <section className="storage-panel rounded-xl border border-border bg-background/40 p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Database className="size-4" /></span>
            <h3 className="text-[15px] font-semibold">{t('modal.storageTitle')}</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-card px-3.5 py-3">
              <span className="block text-[12.5px] text-muted-foreground">{t('modal.totalOnDisk')}</span>
              <strong className="mt-0.5 block text-[20px] font-semibold tabular-nums">{formatBytes(storage.totalBytes)}</strong>
            </div>
            <div className="rounded-lg border border-border bg-card px-3.5 py-3">
              <span className="block text-[12.5px] text-muted-foreground">{t('modal.database')}</span>
              <strong className="mt-0.5 block text-[20px] font-semibold tabular-nums">{formatBytes(storage.databaseBytes)}</strong>
            </div>
          </div>
          <div className="mt-4 space-y-1 text-[13px] text-muted-foreground">
            {storage.profiles.map((profile) => (
              <p key={profile.profileId}>
                {t('modal.profileStorage', { id: profile.profileId, evidence: profile.evidence, activities: profile.activities, timeEntries: profile.timeEntries, allocations: profile.allocations, reports: profile.reports, selections: profile.selections, deliveries: profile.jiraDeliveries })}
              </p>
            ))}
          </div>
          <Disclosure title={t('common.advanced')} className="mt-4 bg-card/60" summaryClassName="px-3 py-2 text-[13px]">
            <div className="jira-status-grid grid gap-2 text-[13px] sm:grid-cols-2">
              <span><strong className="mr-1.5 text-muted-foreground">{t('modal.walShm')}</strong> {formatBytes(storage.walBytes)} / {formatBytes(storage.shmBytes)}</span>
              <span><strong className="mr-1.5 text-muted-foreground">{t('modal.journalSync')}</strong> {storage.journalMode} · {storage.synchronous === 1 ? 'NORMAL' : storage.synchronous}</span>
              <span><strong className="mr-1.5 text-muted-foreground">{t('modal.pages')}</strong> {storage.pageCount} × {storage.pageSize} B · {t('modal.freePages', { count: storage.freelistPages })}</span>
              <span><strong className="mr-1.5 text-muted-foreground">{t('modal.autoVacuum')}</strong> {storage.autoVacuum === 2 ? t('modal.autoVacuumIncremental') : storage.autoVacuum === 1 ? t('modal.autoVacuumFull') : t('modal.autoVacuumNone')}</span>
            </div>
            <details className="mt-3">
              <summary className="text-[13px] text-muted-foreground underline-offset-2 hover:underline">{t('modal.tableSizes', { count: storage.tables.length })}</summary>
              <div className="storage-tables mt-2 flex flex-wrap gap-2 text-[12px] text-muted-foreground">
                {storage.tables.map((table) => <span key={table.table} className="rounded-md border border-border bg-background px-2 py-1"><code>{table.table}</code> {t('modal.rows', { count: table.rows })}{table.bytes !== null ? ` · ${formatBytes(table.bytes)}` : ''}</span>)}
              </div>
            </details>
            <ul className="storage-notes mt-3 list-disc space-y-1 pl-5 text-[12.5px] text-muted-foreground">
              {storage.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          </Disclosure>
          <div className="form-actions mt-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => { void compact(false); }}>
              <HardDrive />
              {t('modal.optimizeWal')}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => { void compact(true); }}>
              <RefreshCw />
              {t('modal.vacuumSpace')}
            </Button>
          </div>
          <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">{t('modal.vacuumNote')}</p>
        </section>
      )}

      <section className="danger-zone rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('modal.retentionTitle')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('modal.retentionNote')}</p>
        <div className="inline-form mt-3 flex flex-wrap items-end gap-3">
          <div className="grid min-w-[260px] flex-1 gap-2">
            <Label htmlFor="retention-before">{t('modal.retentionLabel')}</Label>
            <Input id="retention-before" value={before} onChange={(event) => setBefore(event.target.value)} />
          </div>
          <Button variant="secondary" disabled={busy || !before.trim()} onClick={() => { void saveCutoffPreference(); }}>
            {t('settings.retention.savePreference')}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await api<{ deleted: number }>('/api/retention/delete-before', { method: 'POST', body: { profileId: state.profile.id, before } });
                await updateSettings({ retention: { cutoff: before } }).catch(() => undefined);
                await onChanged(); onToast(t('modal.retentionToast', { count: result.deleted }));
              } catch (error) { onError(error instanceof Error ? error.message : t('modal.retentionError')); }
              finally { setBusy(false); }
            }}
          >
            {t('modal.applyRetention')}
          </Button>
        </div>
      </section>

      <section className="danger-zone rounded-xl border border-border bg-background/40 p-5">
        <h3 className="text-[15px] font-semibold">{t('modal.rebuildTitle')}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('modal.rebuildNote')}</p>
        <Button
          variant="secondary"
          className="mt-3"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const result = await api<{ sources: number; imported: number }>('/api/profile/rebuild', { method: 'POST', body: { profileId: state.profile.id } });
              await onChanged(); onToast(t('modal.rebuiltToast', { sources: result.sources, imported: result.imported }));
            } catch (error) { onError(error instanceof Error ? error.message : t('modal.rebuildError')); }
            finally { setBusy(false); }
          }}
        >
          {t('modal.rebuild')}
        </Button>
      </section>

      <section className="danger-zone rounded-xl border border-destructive/30 bg-destructive/5 p-5">
        <div className="flex items-center gap-2">
          <AlertTriangle className="size-4 text-destructive" />
          <h3 className="text-[15px] font-semibold text-destructive">{t('modal.purgeTitle')}</h3>
        </div>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{t('modal.purgeNote')}</p>
        <div className="inline-check mt-3 flex items-start gap-2.5">
          <Checkbox id="purge-confirm" aria-label={t('modal.purgeConfirm')} checked={purgeConfirm} onCheckedChange={(value) => setPurgeConfirm(value === true)} className="mt-0.5" />
          <Label htmlFor="purge-confirm" className="cursor-pointer text-[13.5px] font-normal leading-relaxed text-secondary-foreground">{t('modal.purgeConfirm')}</Label>
        </div>
        <Button
          variant="destructive"
          className="mt-3"
          disabled={!purgeConfirm || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api('/api/profile/purge', { method: 'POST', body: { profileId: state.profile.id, confirm: true } });
              onClose(); await onPurged(); onToast(t('modal.purgedToast'));
            } catch (error) { onError(error instanceof Error ? error.message : t('modal.purgeError')); }
            finally { setBusy(false); }
          }}
        >
          {t('modal.purge')}
        </Button>
      </section>

      <div className="encryption-note flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
        <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div>
          <strong className="text-[14px] font-semibold">{t('modal.encryptionTitle')}</strong>
          <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">{t('modal.encryptionNote')}</p>
        </div>
      </div>
    </div>
  );
}
