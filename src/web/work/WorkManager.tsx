import { useEffect, useRef, useState } from 'react';
import { WORK_ROLES, type ReviewState, type WorkMode } from '../../contracts.js';
import { api } from '../api.js';
import { useI18n, type TranslationKey } from '../i18n.js';

interface Props {
  state: ReviewState;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
  onToast: (message: string) => void;
}

const WORK_MODES: WorkMode[] = ['company_employee', 'outsourcing', 'personal'];

export function WorkManager({ state, onClose, onChanged, onError, onToast }: Props) {
  const { t } = useI18n();
  const profileId = state.profile.id;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [clientForm, setClientForm] = useState({ name: '', code: '', color: '#6e8fff' });
  const [projectForm, setProjectForm] = useState({
    name: '', clientId: state.filters.clientId ?? '', role: '', color: '#49b6a5',
  });
  const [workMode, setWorkMode] = useState<WorkMode>(state.profile.workMode);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
    <div className="modal-backdrop work-manager-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal work-manager" role="dialog" aria-modal="true" aria-labelledby="work-manager-title" tabIndex={-1} ref={dialogRef}>
        <header className="modal-head">
          <div>
            <p className="step-label modal-eyebrow">{t('work.workMode')}</p>
            <h2 id="work-manager-title">{t('work.managerTitle')}</h2>
          </div>
          <button type="button" className="text-button" onClick={onClose}>{t('common.close')}</button>
        </header>
        <div className="work-manager-body">
          <p className="micro-copy">{t('work.managerNote')}</p>
          <label className="work-mode-field">{t('work.workMode')}
            <select value={workMode} disabled={busy} onChange={(event) => { void updateWorkMode(event.target.value as WorkMode); }}>
              {WORK_MODES.map((mode) => (
                <option key={mode} value={mode}>{t(`onboarding.workMode.${mode}` as TranslationKey)}</option>
              ))}
            </select>
          </label>

          <section className="work-manager-section">
            <h3>{t('work.clients')}</h3>
            {state.clients.length === 0 && <p className="micro-copy">{t('work.noClients')}</p>}
            <ul className="work-entity-list">
              {state.clients.map((client) => (
                <li key={client.id}>
                  <span className="work-entity-dot" style={{ background: client.color ?? 'var(--text-faint)' }} aria-hidden="true" />
                  <strong>{client.name}</strong>
                  {client.code && <span className="work-entity-code">{client.code}</span>}
                  <span className="work-entity-meta">{state.projects.filter((project) => project.clientId === client.id).length} {t('work.projects')}</span>
                  <button type="button" className="text-button" disabled={busy} onClick={() => { void removeClient(client.id); }}>{t('work.delete')}</button>
                </li>
              ))}
            </ul>
            <form className="work-inline-form" onSubmit={(event) => { event.preventDefault(); void addClient(); }}>
              <label>{t('work.clientName')}
                <input required value={clientForm.name} onChange={(event) => setClientForm({ ...clientForm, name: event.target.value })} />
              </label>
              <label>{t('work.clientCode')}
                <input value={clientForm.code} onChange={(event) => setClientForm({ ...clientForm, code: event.target.value })} />
              </label>
              <label className="work-color-field">{t('work.color')}
                <input type="color" value={clientForm.color} onChange={(event) => setClientForm({ ...clientForm, color: event.target.value })} />
              </label>
              <button type="submit" className="secondary-button" disabled={busy}>{t('work.addClient')}</button>
            </form>
          </section>

          <section className="work-manager-section">
            <h3>{t('work.projects')}</h3>
            {state.projects.length === 0 && <p className="micro-copy">{t('work.noProjects')}</p>}
            <ul className="work-entity-list">
              {state.projects.map((project) => {
                const owner = state.clients.find((client) => client.id === project.clientId);
                return (
                  <li key={project.id}>
                    <span className="work-entity-dot" style={{ background: project.color ?? 'var(--text-faint)' }} aria-hidden="true" />
                    <strong>{project.name}</strong>
                    {project.code && <span className="work-entity-code">{project.code}</span>}
                    {owner && <span className="work-entity-meta">{owner.name}</span>}
                    <select aria-label={t('work.role')} value={project.role ?? ''} disabled={busy}
                      onChange={(event) => { void updateRole(project.id, event.target.value); }}>
                      <option value="">{t('work.noRole')}</option>
                      {roleOptions.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                    </select>
                    <button type="button" className="text-button" disabled={busy} onClick={() => { void removeProject(project.id); }}>{t('work.delete')}</button>
                  </li>
                );
              })}
            </ul>
            <form className="work-inline-form" onSubmit={(event) => { event.preventDefault(); void addProject(); }}>
              <label>{t('work.projectName')}
                <input required value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} />
              </label>
              <label>{t('work.clientOptional')}
                <select value={projectForm.clientId} onChange={(event) => setProjectForm({ ...projectForm, clientId: event.target.value })}>
                  <option value="">{t('work.noClient')}</option>
                  {state.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
              </label>
              <label>{t('work.role')}
                <select value={projectForm.role} onChange={(event) => setProjectForm({ ...projectForm, role: event.target.value })}>
                  <option value="">{t('work.noRole')}</option>
                  {roleOptions.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                </select>
              </label>
              <label className="work-color-field">{t('work.color')}
                <input type="color" value={projectForm.color} onChange={(event) => setProjectForm({ ...projectForm, color: event.target.value })} />
              </label>
              <button type="submit" className="secondary-button" disabled={busy}>{t('work.addProject')}</button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
