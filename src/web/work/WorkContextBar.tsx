import { useState } from 'react';
import type { ReviewState } from '../../contracts.js';
import { useI18n } from '../i18n.js';
import { WorkManager } from './WorkManager.js';
import './work.css';

interface Props {
  state: ReviewState;
  busy: boolean;
  onFilterChange: (changes: { clientId: string | null; projectId: string | null }) => Promise<void>;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

export function WorkContextBar({ state, busy, onFilterChange, onChanged, onError, onToast }: Props) {
  const { t } = useI18n();
  const [managerOpen, setManagerOpen] = useState(false);
  const clientId = state.filters.clientId ?? '';
  const projectId = state.filters.projectId ?? '';
  const projects = state.projects.filter((project) => {
    if (!clientId) return true;
    return project.clientId === clientId || project.clientId === null;
  });
  return (
    <>
      <div className="work-context-bar" role="group" aria-label={t('work.contextAria')}>
        <label className="work-filter">
          <span>{t('work.clientFilter')}</span>
          <select aria-label={t('work.clientFilter')} value={clientId} disabled={busy}
            onChange={(event) => { void onFilterChange({ clientId: event.target.value || null, projectId: null }); }}>
            <option value="">{t('work.allClients')}</option>
            {state.clients.map((client) => (
              <option key={client.id} value={client.id}>{client.code ? `${client.code} · ${client.name}` : client.name}</option>
            ))}
          </select>
        </label>
        <label className="work-filter">
          <span>{t('work.projectFilter')}</span>
          <select aria-label={t('work.projectFilter')} value={projectId} disabled={busy}
            onChange={(event) => { void onFilterChange({ clientId: state.filters.clientId, projectId: event.target.value || null }); }}>
            <option value="">{t('work.allProjects')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{project.code ? `${project.code} · ${project.name}` : project.name}</option>
            ))}
          </select>
        </label>
        <button type="button" className="secondary-button compact work-manage-button" disabled={busy} onClick={() => setManagerOpen(true)}>
          {t('work.manage')}
        </button>
      </div>
      {managerOpen && (
        <WorkManager state={state} onClose={() => setManagerOpen(false)} onChanged={onChanged} onError={onError} onToast={onToast} />
      )}
    </>
  );
}
