import { useEffect, useState } from 'react';
import type { PolicyDocument } from '../../contracts.js';
import { api } from '../api.js';
import { useI18n } from '../i18n.js';
import { SettingsCard, SettingsDetails } from './SettingsUi.js';
import type { SettingsSectionProps } from './types.js';

const TEMPLATE_POLICY: PolicyDocument = {
  schemaVersion: '1.0', version: 'LOCAL-1', entity: 'Your entity', reportingBasis: 'Management review estimate',
  effectiveFrom: '2027-01-01', reviewer: 'Controller name', sourceReference: 'Dated register reference',
  projects: [{ name: 'Project name', entity: 'Your entity', costCenter: 'COST-CENTER', budgetCategory: 'Budget category', phase: 'Phase', hourlyCostRate: '0', currency: 'RON' }],
  rules: [{ project: 'Project name', phase: 'Phase', activityPattern: 'pattern', from: '2027-01-01', to: '2027-12-31', suggestion: 'OPEX_CANDIDATE', rationale: 'Why the dated register supports this review candidate' }],
};

export function PolicySection({ state, onChanged, onError, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const [policyText, setPolicyText] = useState(JSON.stringify(TEMPLATE_POLICY, null, 2));
  const [policyVersion, setPolicyVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api<{ policy: PolicyDocument | null }>(`/api/policy?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => {
        if (result.policy) {
          setPolicyText(JSON.stringify(result.policy, null, 2));
          setPolicyVersion(result.policy.version);
        } else {
          setPolicyVersion(null);
        }
      })
      .catch(() => undefined);
  }, [state.profile.id]);

  const importPolicy = async (): Promise<void> => {
    setBusy(true);
    try {
      const document = JSON.parse(policyText) as unknown;
      const result = await api<{ policyVersion: string; allocations: unknown[] }>('/api/policy/import', {
        method: 'POST', body: { profileId: state.profile.id, document },
      });
      setPolicyVersion(result.policyVersion);
      await onChanged();
      onToast(t('settings.policy.imported', { version: result.policyVersion }));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.policy.importFailed'));
    } finally {
      setBusy(false);
    }
  };

  const removePolicy = async (): Promise<void> => {
    if (!policyVersion) return;
    setBusy(true);
    try {
      await api(`/api/policy/${encodeURIComponent(policyVersion)}?profileId=${encodeURIComponent(state.profile.id)}`, { method: 'DELETE' });
      setPolicyVersion(null);
      await onChanged();
      onToast(t('settings.policy.removed'));
    } catch (error) {
      onError(error instanceof Error ? error.message : t('settings.policy.removeFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-stack">
      <p className="settings-lede">{t('settings.policy.intro')}</p>

      <SettingsCard>
        <div className="settings-status-row">
          <div>
            <strong>{policyVersion ? t('settings.policy.active', { version: policyVersion }) : t('settings.policy.none')}</strong>
            <p className="settings-muted">{t('settings.policy.help')}</p>
          </div>
          {policyVersion && (
            <button type="button" className="text-button danger" disabled={busy} onClick={() => { void removePolicy(); }}>
              {t('settings.policy.remove')}
            </button>
          )}
        </div>
      </SettingsCard>

      <SettingsCard>
        <label className="file-button settings-file-button">
          {t('settings.policy.loadFile')}
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              void file.text().then((text) => setPolicyText(text));
            }}
          />
        </label>
        <SettingsDetails summary={t('settings.policy.editor')}>
          <label className="settings-field">
            <span className="visually-hidden">{t('settings.policy.editor')}</span>
            <textarea
              className="policy-editor"
              rows={16}
              spellCheck={false}
              value={policyText}
              onChange={(event) => setPolicyText(event.target.value)}
            />
          </label>
        </SettingsDetails>
        <div className="settings-form-actions">
          <button type="button" className="primary-button" disabled={busy} onClick={() => { void importPolicy(); }}>
            {t('settings.policy.import')}
          </button>
        </div>
        <SettingsDetails summary={t('settings.policy.technical')}>
          <p className="settings-muted">{t('modal.policyNote')}</p>
        </SettingsDetails>
      </SettingsCard>
    </div>
  );
}
