import { GitPullRequest, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ForgeConnection } from '../../../contracts.js';
import { api } from '../../api.js';
import { Button } from '../../components/ui/button.js';
import { cn } from '../../components/ui/utils.js';
import { useI18n } from '../../i18n.js';
import { SettingsGroup, SubHeading } from '../SectionHeader.js';

interface Props {
  profileId: string;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

/** GitHub and GitLab pull requests and reviews, read through the CLI the user is signed in to. */
export function ForgesGroup({ profileId, onChanged, onError, onToast }: Props) {
  const { t } = useI18n();
  const [forges, setForges] = useState<ForgeConnection[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api<{ forges: ForgeConnection[] }>(`/api/forges?profileId=${encodeURIComponent(profileId)}`)
      .then((result) => { if (!cancelled) setForges(result.forges); })
      .catch(() => { if (!cancelled) setForges([]); });
    return () => { cancelled = true; };
  }, [profileId]);

  const toggle = async (forge: ForgeConnection): Promise<void> => {
    setBusy(forge.forge);
    try {
      if (forge.connected) {
        const result = await api<{ forges: ForgeConnection[] }>('/api/forges/disconnect', { method: 'POST', body: { profileId, forge: forge.forge } });
        setForges(result.forges);
        onToast(t('forges.disconnected', { name: forge.label }));
      } else {
        const result = await api<{ forges: ForgeConnection[]; imported: number }>('/api/forges/connect', { method: 'POST', body: { profileId, forge: forge.forge } });
        setForges(result.forges);
        onToast(t('forges.connected', { name: forge.label, count: result.imported }));
      }
      await onChanged();
    } catch (error) { onError(error instanceof Error ? error.message : t('forges.error')); }
    finally { setBusy(null); }
  };

  return (
    <section>
      <SubHeading hint={t('forges.hint')}>{t('forges.title')}</SubHeading>
      <SettingsGroup className="forges">
        {forges === null && <p className="flex items-center gap-2 px-4 py-3 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t('forges.checking')}</p>}
        {forges?.map((forge) => (
          <div key={forge.forge} className="forge-row flex items-center gap-3 px-4 py-3" data-forge={forge.forge}>
            <GitPullRequest className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <strong className="block font-medium">{forge.label}</strong>
              <p className={cn('truncate text-[12px]', forge.lastError ? 'text-destructive' : 'text-muted-foreground')}>
                {forge.lastError
                  ?? (forge.connected
                    ? t('forges.reading', { login: forge.login ?? '', count: forge.records })
                    : forge.available
                      ? t('forges.signedIn', { login: forge.login ?? '', command: forge.command })
                      : !forge.problem || /not installed/.test(forge.problem) ? t('forges.missing', { command: forge.command }) : forge.problem)}
              </p>
            </div>
            <Button
              variant={forge.connected ? 'ghost' : 'secondary'}
              size="sm"
              disabled={busy !== null || (!forge.available && !forge.connected)}
              onClick={() => { void toggle(forge); }}
            >
              {busy === forge.forge && <Loader2 className="animate-spin" />}
              {forge.connected ? t('forges.stop') : t('forges.use')}
            </Button>
          </div>
        ))}
      </SettingsGroup>
    </section>
  );
}
