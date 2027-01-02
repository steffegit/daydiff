import { WORK_ROLES, type Client, type Project } from '../../contracts.js';
import { Label } from '../components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select.js';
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
  idPrefix?: string;
}

const NONE = '__none__';
const LEGACY = '__legacy__';

export function ActivityContextFields({ clients, projects, value, onChange, idPrefix = 'ctx' }: Props) {
  const { t } = useI18n();
  const clientSelectValue = value.clientId ?? (value.client ? LEGACY : NONE);
  const projectSelectValue = value.projectId ?? (value.project ? LEGACY : NONE);
  const availableProjects = projects.filter((project) => {
    if (!value.clientId) return true;
    return project.clientId === value.clientId || project.clientId === null;
  });
  const roleValue = value.role ?? NONE;
  const roleOptions = [...new Set<string>([...WORK_ROLES, ...(value.role ? [value.role] : [])])];
  const roleLabel = (role: string): string => {
    const key = `work.role.${role}` as TranslationKey;
    const translated = t(key);
    return translated === key ? role : translated;
  };

  const selectClient = (raw: string): void => {
    if (raw === LEGACY) return;
    if (raw === NONE) {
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
    if (raw === LEGACY) return;
    if (raw === NONE) {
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

  const selectedClient = clients.find((client) => client.id === value.clientId);

  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-client`} className="flex items-center gap-2">
          {t('activity.client')}
          {selectedClient?.color && <span className="size-2 rounded-full" style={{ background: selectedClient.color }} aria-hidden="true" />}
        </Label>
        <Select value={clientSelectValue} onValueChange={selectClient}>
          <SelectTrigger id={`${idPrefix}-client`} aria-label={t('activity.client')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t('work.noClient')}</SelectItem>
            {value.client && !value.clientId && <SelectItem value={LEGACY}>{value.client} ({t('work.unlinked')})</SelectItem>}
            {clients.map((client) => (
              <SelectItem key={client.id} value={client.id}>{client.code ? `${client.code} · ${client.name}` : client.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-project`}>{t('activity.project')}</Label>
        <Select value={projectSelectValue} onValueChange={selectProject}>
          <SelectTrigger id={`${idPrefix}-project`} aria-label={t('activity.project')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItemNone label={t('work.noProject')} />
            {value.project && !value.projectId && <SelectItem value={LEGACY}>{value.project} ({t('work.unlinked')})</SelectItem>}
            {availableProjects.map((project) => (
              <SelectItem key={project.id} value={project.id}>{project.code ? `${project.code} · ${project.name}` : project.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-role`}>{t('work.role')}</Label>
        <Select value={roleValue} onValueChange={(raw) => onChange({ ...value, role: raw === NONE ? null : raw })}>
          <SelectTrigger id={`${idPrefix}-role`} aria-label={t('work.role')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t('work.noRole')}</SelectItem>
            {roleOptions.map((role) => <SelectItem key={role} value={role}>{roleLabel(role)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}

function SelectItemNone({ label }: { label: string }) {
  return <SelectItem value={NONE}>{label}</SelectItem>;
}
