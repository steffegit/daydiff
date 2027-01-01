import { FileJson, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PolicyDocument } from '../../../contracts.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { Disclosure } from '../../components/ui/disclosure.js';
import { useI18n } from '../../i18n.js';
import { SectionHeader } from '../SectionHeader.js';
import type { SettingsSectionProps } from '../types.js';

const TEMPLATE_POLICY: PolicyDocument = {
  schemaVersion: '1.0', version: 'LOCAL-1', entity: 'Your entity', reportingBasis: 'Management review estimate',
  effectiveFrom: '2027-01-01', reviewer: 'Controller name', sourceReference: 'Dated register reference',
  projects: [{ name: 'Project name', entity: 'Your entity', costCenter: 'COST-CENTER', budgetCategory: 'Budget category', phase: 'Phase', hourlyCostRate: '0', currency: 'RON' }],
  rules: [{ project: 'Project name', phase: 'Phase', activityPattern: 'pattern', from: '2027-01-01', to: '2027-12-31', suggestion: 'OPEX_CANDIDATE', rationale: 'Why the dated register supports this review candidate' }],
};

export function PolicySection({ state, onChanged, onError, onToast }: SettingsSectionProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [policyText, setPolicyText] = useState(JSON.stringify(TEMPLATE_POLICY, null, 2));
  const [policyVersion, setPolicyVersion] = useState<string | null>(null);

  useEffect(() => {
    void api<{ policy: PolicyDocument | null }>(`/api/policy?profileId=${encodeURIComponent(state.profile.id)}`)
      .then((result) => {
        if (result.policy) { setPolicyText(JSON.stringify(result.policy, null, 2)); setPolicyVersion(result.policy.version); }
        else setPolicyVersion(null);
      }).catch(() => undefined);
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
      onToast(t('modal.policyImported', { version: result.policyVersion }));
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.policyImportError')); }
    finally { setBusy(false); }
  };

  const removePolicy = async (): Promise<void> => {
    if (!policyVersion) return;
    setBusy(true);
    try {
      await api(`/api/policy/${encodeURIComponent(policyVersion)}?profileId=${encodeURIComponent(state.profile.id)}`, { method: 'DELETE' });
      setPolicyVersion(null);
      await onChanged();
      onToast(t('modal.policyRemoved'));
    } catch (error) { onError(error instanceof Error ? error.message : t('modal.policyRemoveError')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title={t('settings.policy.title')} subtitle={t('settings.policy.subtitle')} />

      <div className="policy-status flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/40 p-4">
        <div className="flex items-center gap-2.5">
          <span className={`flex size-9 items-center justify-center rounded-lg ${policyVersion ? 'bg-brand-soft text-brand' : 'bg-muted text-muted-foreground'}`}>
            <ShieldCheck className="size-[18px]" />
          </span>
          <span className="text-[14.5px] font-medium">{policyVersion ? t('modal.activePolicy', { version: policyVersion }) : t('modal.noPolicy')}</span>
        </div>
        {policyVersion && (
          <Button variant="dangerOutline" size="sm" disabled={busy} onClick={() => { void removePolicy(); }}>
            <Trash2 />
            {t('modal.removePolicy')}
          </Button>
        )}
      </div>

      <p className="text-[14px] leading-relaxed text-muted-foreground">{t('modal.policyNote')}</p>

      <Disclosure
        title={t('settings.policy.advanced')}
        icon={<FileJson className="size-4 text-muted-foreground" />}
        className="bg-background/40"
        defaultOpen={!policyVersion}
      >
        <div className="space-y-4">
          <label className="file-button inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-[13.5px] font-medium text-secondary-foreground transition-colors hover:bg-accent">
            {t('modal.loadPolicyFile')}
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void file.text().then((text) => setPolicyText(text));
              }}
            />
          </label>
          <div className="grid gap-2">
            <label className="text-[13px] font-medium text-muted-foreground" htmlFor="policy-editor">{t('modal.policyJson')}</label>
            <textarea
              id="policy-editor"
              className="policy-editor min-h-[280px] w-full rounded-lg border border-input bg-background p-3 font-mono text-[12.5px] leading-relaxed text-foreground"
              rows={16}
              spellCheck={false}
              value={policyText}
              onChange={(event) => setPolicyText(event.target.value)}
            />
          </div>
          <Button variant="primary" disabled={busy} onClick={() => { void importPolicy(); }}>{t('modal.validatePolicy')}</Button>
        </div>
      </Disclosure>
    </div>
  );
}
