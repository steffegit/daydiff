import { FolderInput, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WorkRule } from '../../../contracts.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { useI18n } from '../../i18n.js';
import { SettingsGroup, SubHeading } from '../SectionHeader.js';

/** Rules the person accepted from "Needs you"; only shown once there is one. */
export function RulesGroup({ profileId, onError }: { profileId: string; onError: (message: string) => void }) {
  const { t } = useI18n();
  const [rules, setRules] = useState<WorkRule[]>([]);

  useEffect(() => {
    let cancelled = false;
    void api<{ rules: WorkRule[] }>(`/api/rules?profileId=${encodeURIComponent(profileId)}`)
      .then((result) => { if (!cancelled) setRules(result.rules); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [profileId]);

  const remove = async (rule: WorkRule): Promise<void> => {
    try {
      const result = await api<{ rules: WorkRule[] }>('/api/rules/remove', { method: 'POST', body: { profileId, ruleId: rule.id } });
      setRules(result.rules);
    } catch (error) { onError(error instanceof Error ? error.message : t('settings.saveError')); }
  };

  if (rules.length === 0) return null;
  return (
    <section>
      <SubHeading hint={t('settings.rules.hint')}>{t('settings.rules.title')}</SubHeading>
      <SettingsGroup className="work-rules">
        {rules.map((rule) => (
          <div key={rule.id} className="work-rule flex items-center gap-3 px-4 py-2.5">
            <FolderInput className="size-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0 flex-1 truncate text-[13px]">{t('settings.rules.row', { folder: rule.label, project: rule.project })}</p>
            <Button variant="ghost" size="iconSm" aria-label={t('settings.rules.remove', { folder: rule.label })} onClick={() => { void remove(rule); }}><Trash2 /></Button>
          </div>
        ))}
      </SettingsGroup>
    </section>
  );
}
