import { Building2 } from 'lucide-react';
import { useState } from 'react';
import type { ReviewState } from '../../contracts.js';
import { Button } from '../components/ui/button.js';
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
      <div className="work-context-bar flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl border border-border bg-card px-4 py-3" role="group" aria-label={t('work.contextAria')}>
        <div className="work-filter flex min-w-0 items-center gap-2">
          <span className="text-[13px] font-medium text-muted-foreground">{t('work.clientFilter')}</span>
          <Select
            value={clientId}
            disabled={busy}
            onValueChange={(value) => { void onFilterChange({ clientId: value === ALL ? null : value, projectId: null }); }}
          >
            <SelectTrigger aria-label={t('work.clientFilter')} className="h-9 w-[160px] bg-background text-[13.5px] sm:w-[190px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('work.allClients')}</SelectItem>
              {state.clients.map((client) => (
                <SelectItem key={client.id} value={client.id}>{client.code ? `${client.code} · ${client.name}` : client.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="work-filter flex min-w-0 items-center gap-2">
          <span className="text-[13px] font-medium text-muted-foreground">{t('work.projectFilter')}</span>
          <Select
            value={projectId}
            disabled={busy}
            onValueChange={(value) => { void onFilterChange({ clientId: state.filters.clientId, projectId: value === ALL ? null : value }); }}
          >
            <SelectTrigger aria-label={t('work.projectFilter')} className="h-9 w-[160px] bg-background text-[13.5px] sm:w-[190px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('work.allProjects')}</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>{project.code ? `${project.code} · ${project.name}` : project.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="ghost" size="sm" className="work-manage-button ml-auto" disabled={busy} onClick={() => setManagerOpen(true)}>
          <Building2 />
          {t('work.manage')}
        </Button>
      </div>
      {managerOpen && (
        <WorkManager state={state} onClose={() => setManagerOpen(false)} onChanged={onChanged} onError={onError} onToast={onToast} />
      )}
    </>
  );
}
