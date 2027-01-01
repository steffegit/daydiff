import { WORK_ROLES, type Client, type Project } from '../../contracts.js';
import { useI18n, type TranslationKey } from '../i18n.js';

export interface ActivityContextValue {
  client: string;
  project: string;
  clientId: string | null;
  projectId: string | null;
  role: string | null;
}

interface Props {
  clients: Client[];
  projects: Project[];
  value: ActivityContextValue;
  onChange: (next: ActivityContextValue) => void;
}

export function ActivityContextFields({ clients, projects, value, onChange }: Props) {
  const { t } = useI18n();
  const clientSelectValue = value.clientId ?? (value.client ? '__legacy__' : '');
  const selectedClient = clients.find((client) => client.id === value.clientId) ?? null;
  const projectSelectValue = value.projectId ?? (value.project ? '__legacy__' : '');
  const availableProjects = projects.filter((project) => {
    if (!value.clientId) return true;
    return project.clientId === value.clientId || project.clientId === null;
  });
  const roleValue = value.role ?? '';
  const roleOptions = [...new Set<string>([...WORK_ROLES, ...(roleValue ? [roleValue] : [])])];
  const roleLabel = (role: string): string => {
    const key = `work.role.${role}` as TranslationKey;
    const translated = t(key);
    return translated === key ? role : translated;
  };

  const selectClient = (raw: string): void => {
    if (raw === '__legacy__') return;
    if (!raw) {
      const currentProject = projects.find((project) => project.id === value.projectId);
      const clearProject = Boolean(currentProject && currentProject.clientId !== null);
      onChange({
        ...value, clientId: null, client: '',
        projectId: clearProject ? null : value.projectId, project: clearProject ? '' : value.project,
      });
      return;
    }
    const client = clients.find((item) => item.id === raw);
    if (!client) return;
    const currentProject = projects.find((project) => project.id === value.projectId);
    const clearProject = Boolean(currentProject && currentProject.clientId !== null && currentProject.clientId !== client.id);
    onChange({
      ...value, clientId: client.id, client: client.name,
      projectId: clearProject ? null : value.projectId, project: clearProject ? '' : value.project,
    });
  };

  const selectProject = (raw: string): void => {
    if (raw === '__legacy__') return;
    if (!raw) {
      onChange({ ...value, projectId: null, project: '' });
      return;
    }
    const project = projects.find((item) => item.id === raw);
    if (!project) return;
    if (project.clientId) {
      const owner = clients.find((client) => client.id === project.clientId);
      if (owner) {
        onChange({ ...value, projectId: project.id, project: project.name, clientId: owner.id, client: owner.name });
        return;
      }
    }
    onChange({ ...value, projectId: project.id, project: project.name });
  };

  return (
    <>
      <label>{t('activity.client')}
        <select aria-label={t('activity.client')} value={clientSelectValue} onChange={(event) => selectClient(event.target.value)}>
          <option value="">{t('work.noClient')}</option>
          {value.client && !value.clientId && <option value="__legacy__">{value.client} ({t('work.unlinked')})</option>}
          {clients.map((client) => (
            <option key={client.id} value={client.id}>{client.code ? `${client.code} · ${client.name}` : client.name}</option>
          ))}
        </select>
      </label>
      <label>{t('activity.project')}
        <select aria-label={t('activity.project')} value={projectSelectValue} onChange={(event) => selectProject(event.target.value)}>
          <option value="">{t('work.noProject')}</option>
          {value.project && !value.projectId && <option value="__legacy__">{value.project} ({t('work.unlinked')})</option>}
          {availableProjects.map((project) => (
            <option key={project.id} value={project.id}>{project.code ? `${project.code} · ${project.name}` : project.name}</option>
          ))}
        </select>
      </label>
      <label>{t('work.role')}
        <select aria-label={t('work.role')} value={roleValue} onChange={(event) => onChange({ ...value, role: event.target.value || null })}>
          <option value="">{t('work.noRole')}</option>
          {roleOptions.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
        </select>
      </label>
      {selectedClient?.color && <span className="work-context-color-hint" aria-hidden="true" style={{ background: selectedClient.color }} />}
    </>
  );
}
