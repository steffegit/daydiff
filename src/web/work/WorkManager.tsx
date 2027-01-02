import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { WORK_ROLES, type ReviewState, type WorkMode } from '../../contracts.js';
import { api } from '../api.js';
import { Badge } from '../components/ui/badge.js';
import { Button } from '../components/ui/button.js';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog.js';
import { Input } from '../components/ui/input.js';
import { Label } from '../components/ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select.js';
import { useI18n, type TranslationKey } from '../i18n.js';

interface Props {
  state: ReviewState;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

const WORK_MODES: WorkMode[] = ['company_employee', 'outsourcing', 'personal'];

export function WorkManagerContent({ state, onChanged, onError, onToast }: Omit<Props, 'onClose'>) {
  const { t } = useI18n();
  const profileId = state.profile.id;
  const [busy, setBusy] = useState(false);
  const [clientForm, setClientForm] = useState({ name: '', code: '', color: '#6e8fff' });
  const [projectForm, setProjectForm] = useState({
    name: '', clientId: state.filters.clientId ?? '', role: '', color: '#49b6a5',
  });
  const [workMode, setWorkMode] = useState<WorkMode>(state.profile.workMode);

  useEffect(() => { setWorkMode(state.profile.workMode); }, [state.profile.workMode]);

  const run = async (action: () => Promise<void>, success: string): Promise<void> => {
    setBusy(true);
    try {
      await action();
      await onChanged();
      onToast(success);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('work.error'));
    } finally { setBusy(false); }
  };

  const addClient = (): Promise<void> => run(async () => {
    if (!clientForm.name.trim()) throw new Error(t('work.error'));
    await api('/api/clients', {
      method: 'POST', body: { profileId, name: clientForm.name.trim(), code: clientForm.code || null, color: clientForm.color || null },
    });
    setClientForm({ name: '', code: '', color: '#6e8fff' });
  }, t('work.saved'));

  const addProject = (): Promise<void> => run(async () => {
    if (!projectForm.name.trim()) throw new Error(t('work.error'));
    await api('/api/projects', {
      method: 'POST', body: {
        profileId, name: projectForm.name.trim(), clientId: projectForm.clientId || null,
        role: projectForm.role || null, color: projectForm.color || null,
      },
    });
    setProjectForm({ ...projectForm, name: '', role: '' });
  }, t('work.saved'));

  const removeClient = (id: string): Promise<void> => run(async () => {
    await api(`/api/clients/${encodeURIComponent(id)}?profileId=${encodeURIComponent(profileId)}`, { method: 'DELETE' });
  }, t('work.saved'));

  const removeProject = (id: string): Promise<void> => run(async () => {
    await api(`/api/projects/${encodeURIComponent(id)}?profileId=${encodeURIComponent(profileId)}`, { method: 'DELETE' });
  }, t('work.saved'));

  const updateRole = (id: string, role: string): Promise<void> => run(async () => {
    await api(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: { profileId, role: role || null } });
  }, t('work.saved'));

  const updateWorkMode = (next: WorkMode): Promise<void> => run(async () => {
    await api(`/api/profile/${encodeURIComponent(profileId)}`, { method: 'PATCH', body: { workMode: next } });
    setWorkMode(next);
  }, t('work.saved'));

  const roleLabel = (role: string): string => {
    const key = `work.role.${role}` as TranslationKey;
    const translated = t(key);
    return translated === key ? role : translated;
  };
  const roleOptions = [...new Set<string>([...WORK_ROLES, ...state.projects.map((project) => project.role).filter((role): role is string => Boolean(role))])];

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-border bg-card p-4">
        <div className="grid max-w-sm gap-2">
          <Label htmlFor="work-mode-select">{t('work.workMode')}</Label>
          <Select value={workMode} onValueChange={(value) => { void updateWorkMode(value as WorkMode); }} disabled={busy}>
            <SelectTrigger id="work-mode-select" aria-label={t('work.workMode')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WORK_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>{t(`onboarding.workMode.${mode}` as TranslationKey)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      <section className="work-manager-section overflow-hidden rounded-lg border border-border bg-card">
        <h3 className="px-4 pt-3 text-[13px] font-semibold">{t('work.clients')}</h3>
        {state.clients.length === 0 && <p className="mt-1 px-4 text-muted-foreground">{t('work.noClients')}</p>}
        <ul className="mt-2 divide-y divide-border border-t border-border">
          {state.clients.map((client) => (
            <li key={client.id} className="flex min-h-11 flex-wrap items-center gap-2.5 px-4 py-1.5">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: client.color ?? 'var(--muted-foreground)' }} aria-hidden="true" />
              <strong className="font-medium">{client.name}</strong>
              {client.code && <Badge variant="neutral" className="font-mono text-[11px]">{client.code}</Badge>}
              <span className="text-[13px] text-muted-foreground">
                {state.projects.filter((project) => project.clientId === client.id).length} {t('work.projects')}
              </span>
              <Button variant="ghost" size="sm" className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => { void removeClient(client.id); }}>
                <Trash2 />
                {t('work.delete')}
              </Button>
            </li>
          ))}
        </ul>
        <form className="grid gap-3 border-t border-border p-4 sm:grid-cols-[1.2fr_0.8fr_auto_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); void addClient(); }}>
          <div className="grid gap-1.5">
            <Label htmlFor="work-client-name">{t('work.clientName')}</Label>
            <Input id="work-client-name" required value={clientForm.name} onChange={(event) => setClientForm({ ...clientForm, name: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="work-client-code">{t('work.clientCode')}</Label>
            <Input id="work-client-code" value={clientForm.code} onChange={(event) => setClientForm({ ...clientForm, code: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="work-client-color">{t('work.color')}</Label>
            <input id="work-client-color" type="color" className="h-8 w-12 cursor-pointer rounded-md border border-input bg-transparent p-1" value={clientForm.color} onChange={(event) => setClientForm({ ...clientForm, color: event.target.value })} />
          </div>
          <Button type="submit" variant="secondary" disabled={busy}>
            <Plus />
            {t('work.addClient')}
          </Button>
        </form>
      </section>

      <section className="work-manager-section overflow-hidden rounded-lg border border-border bg-card">
        <h3 className="px-4 pt-3 text-[13px] font-semibold">{t('work.projects')}</h3>
        {state.projects.length === 0 && <p className="mt-1 px-4 text-muted-foreground">{t('work.noProjects')}</p>}
        <ul className="mt-2 divide-y divide-border border-t border-border">
          {state.projects.map((project) => {
            const owner = state.clients.find((client) => client.id === project.clientId);
            return (
              <li key={project.id} className="flex min-h-11 flex-wrap items-center gap-2.5 px-4 py-1.5">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: project.color ?? 'var(--muted-foreground)' }} aria-hidden="true" />
                <strong className="font-medium">{project.name}</strong>
                {project.code && <Badge variant="neutral" className="font-mono text-[11px]">{project.code}</Badge>}
                {owner && <span className="text-[13px] text-muted-foreground">{owner.name}</span>}
                <div className="ml-auto flex items-center gap-2">
                  <Select value={project.role ?? '__none__'} onValueChange={(value) => { void updateRole(project.id, value === '__none__' ? '' : value); }} disabled={busy}>
                    <SelectTrigger aria-label={t('work.role')} className="h-8 w-[140px] text-[13px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t('work.noRole')}</SelectItem>
                      {roleOptions.map((role) => <SelectItem key={role} value={role}>{roleLabel(role)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="iconSm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" aria-label={`${t('work.delete')} ${project.name}`} disabled={busy} onClick={() => { void removeProject(project.id); }}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        <form className="grid gap-3 border-t border-border p-4 sm:grid-cols-[1.2fr_1fr_1fr_auto_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); void addProject(); }}>
          <div className="grid gap-1.5">
            <Label htmlFor="work-project-name">{t('work.projectName')}</Label>
            <Input id="work-project-name" required value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="work-project-client">{t('work.clientOptional')}</Label>
            <Select value={projectForm.clientId || '__none__'} onValueChange={(value) => setProjectForm({ ...projectForm, clientId: value === '__none__' ? '' : value })}>
              <SelectTrigger id="work-project-client" aria-label={t('work.clientOptional')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('work.noClient')}</SelectItem>
                {state.clients.map((client) => <SelectItem key={client.id} value={client.id}>{client.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="work-project-role">{t('work.role')}</Label>
            <Select value={projectForm.role || '__none__'} onValueChange={(value) => setProjectForm({ ...projectForm, role: value === '__none__' ? '' : value })}>
              <SelectTrigger id="work-project-role" aria-label={t('work.role')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('work.noRole')}</SelectItem>
                {roleOptions.map((role) => <SelectItem key={role} value={role}>{roleLabel(role)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="work-project-color">{t('work.color')}</Label>
            <input id="work-project-color" type="color" className="h-8 w-12 cursor-pointer rounded-md border border-input bg-transparent p-1" value={projectForm.color} onChange={(event) => setProjectForm({ ...projectForm, color: event.target.value })} />
          </div>
          <Button type="submit" variant="secondary" disabled={busy}>
            <Plus />
            {t('work.addProject')}
          </Button>
        </form>
      </section>
    </div>
  );
}

export function WorkManager({ state, onClose, onChanged, onError, onToast }: Props) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="w-[min(860px,calc(100vw-1.5rem))]" closeLabel={t('common.close')}>
        <div className="border-b border-border px-5 py-5 pr-14 sm:px-6">
          <DialogTitle>{t('work.managerTitle')}</DialogTitle>
          <DialogDescription className="mt-1">{t('work.managerNote')}</DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <WorkManagerContent state={state} onChanged={onChanged} onError={onError} onToast={onToast} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
