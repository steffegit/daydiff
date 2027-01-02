import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentCliId, AgentCliStatus, AppPreferences } from '../../../contracts.js';
import { api } from '../../api.js';
import { ProviderIcon } from '../../ProviderIcons.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select.js';
import { Switch } from '../../components/ui/switch.js';
import { useI18n } from '../../i18n.js';
import { SettingsGroup, SettingsRow, SubHeading } from '../SectionHeader.js';

export interface AiStatusResponse { enabled: boolean; agents: AgentCliStatus[]; agent: AgentCliId | null }

interface Props {
  preferences: AppPreferences;
  savePreference: (patch: Partial<AppPreferences>) => Promise<boolean>;
}

/** Opt-in suggestions from the person's own Claude Code or Codex. */
export function AiGroup({ preferences, savePreference }: Props) {
  const { t } = useI18n();
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [serversChecked, setServersChecked] = useState(false);

  useEffect(() => {
    if (!preferences.suggestionsEnabled) return undefined;
    let cancelled = false;
    setStatus(null);
    // Which CLIs are installed is quick; listing their MCP servers health-checks each one, so the
    // Jira line follows once that is done.
    void api<AiStatusResponse>('/api/ai/status')
      .then((result) => {
        if (cancelled) return;
        setStatus(result);
        setServersChecked(false);
        return api<AiStatusResponse>('/api/ai/status?checkServers=1').then((full) => { if (!cancelled) { setStatus(full); setServersChecked(true); } });
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [preferences.suggestionsEnabled]);

  const installed = status?.agents.filter((agent) => agent.installed) ?? [];
  const chosen = status?.agents.find((agent) => agent.id === status.agent) ?? null;

  return (
    <section>
      <SubHeading hint={t('settings.ai.hint')}>{t('settings.ai.title')}</SubHeading>
      <SettingsGroup className="ai-settings">
        <SettingsRow title={t('setup.suggestions')} hint={t('setup.suggestionsBody')} htmlFor="settings-suggestions">
          <Switch id="settings-suggestions" checked={preferences.suggestionsEnabled} onCheckedChange={(value) => { void savePreference({ suggestionsEnabled: value }); }} />
        </SettingsRow>
        {preferences.suggestionsEnabled && (
          <>
            <SettingsRow title={t('settings.ai.agent')} hint={status === null ? t('settings.ai.checking') : installed.length === 0 ? t('settings.ai.none') : t('settings.ai.agentHint')} htmlFor="settings-ai-agent">
              {status === null ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t('settings.ai.checking')} /> : (
                <Select
                  value={preferences.aiAgent || 'auto'}
                  disabled={installed.length === 0}
                  onValueChange={(value) => { void savePreference({ aiAgent: value === 'auto' ? '' : value as AgentCliId }); }}
                >
                  <SelectTrigger id="settings-ai-agent" aria-label={t('settings.ai.agent')} className="w-[200px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{t('settings.ai.auto')}</SelectItem>
                    {status.agents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id} disabled={!agent.installed}>
                        <span className="inline-flex items-center gap-2">
                          <ProviderIcon providerId={agent.id} size={14} />
                          {agent.installed ? agent.label : t('settings.ai.notInstalled', { name: agent.label })}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </SettingsRow>
            {chosen && (
              <p className="ai-jira px-4 py-2.5 text-[12px] text-muted-foreground">
                {!serversChecked ? t('settings.ai.checkingJira', { agent: chosen.label }) : chosen.jiraServer
                  ? t('settings.ai.jiraFound', { server: chosen.jiraServer, agent: chosen.label })
                  : t('settings.ai.jiraMissing', { agent: chosen.label })}
              </p>
            )}
          </>
        )}
      </SettingsGroup>
    </section>
  );
}
