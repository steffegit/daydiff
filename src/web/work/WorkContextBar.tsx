import { Building2 } from 'lucide-react';
import { useState } from 'react';
import type { ReviewState } from '../../contracts.js';
import { Button } from '../components/ui/button.js';
import { Tooltip } from '../components/ui/tooltip.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select.js';
import { useI18n } from '../i18n.js';
import { WorkManager } from './WorkManager.js';

interface Props {
  state: ReviewState;
  busy: boolean;
  onFilterChange: (changes: { clientId: string | null; projectId: string | null }) => Promise<void>;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

const ALL = '__all__';

export function WorkContextBar({ state, busy, onFilterChange, onChanged, onError, onToast }: Props) {
  const { t } = useI18n();
  const [managerOpen, setManagerOpen] = useState(false);
  const clientId = state.filters.clientId ?? ALL;
  const projectId = state.filters.projectId ?? ALL;
  const projects = state.projects.filter((project) => {
    if (clientId === ALL) return true;
    return project.clientId === clientId || project.clientId === null;
  });
  return (
    <>
      <div className="work-context-bar flex flex-wrap items-center gap-1" role="group" aria-label={t('work.contextAria')}>
        <Select
          value={clientId}
          disabled={busy}
          onValueChange={(value) => { void onFilterChange({ clientId: value === ALL ? null : value, projectId: null }); }}
        >
          <SelectTrigger aria-label={t('work.clientFilter')} className="h-7 w-auto max-w-[180px] border-transparent px-2 text-[12.5px] text-muted-foreground hover:text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={ALL}>{t('work.allClients')}</SelectItem>
            {state.clients.map((client) => (
              <SelectItem key={client.id} value={client.id}>{client.code ? `${client.code} · ${client.name}` : client.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={projectId}
          disabled={busy}
          onValueChange={(value) => { void onFilterChange({ clientId: state.filters.clientId, projectId: value === ALL ? null : value }); }}
        >
          <SelectTrigger aria-label={t('work.projectFilter')} className="h-7 w-auto max-w-[180px] border-transparent px-2 text-[12.5px] text-muted-foreground hover:text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value={ALL}>{t('work.allProjects')}</SelectItem>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>{project.code ? `${project.code} · ${project.name}` : project.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Tooltip content={t('work.manage')}>
          <Button variant="ghost" size="iconSm" className="work-manage-button" aria-label={t('work.manage')} disabled={busy} onClick={() => setManagerOpen(true)}>
            <Building2 />
          </Button>
        </Tooltip>
      </div>
      {managerOpen && (
        <WorkManager state={state} onClose={() => setManagerOpen(false)} onChanged={onChanged} onError={onError} onToast={onToast} />
      )}
    </>
  );
}
