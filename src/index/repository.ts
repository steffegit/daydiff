import type { Sqlite } from '../db/database.js';
import {
  SCHEMA_VERSION,
  type Activity,
  type ActivityStatus,
  type Allocation,
  type Billability,
  type Client,
  type Evidence,
  type GlobalSettings,
  type Locale,
  type Project,
  type WorkMode,
  type OutputFormat,
  type PolicyDocument,
  type Profile,
  type ProfileKind,
  type ProviderId,
  type ProviderPreference,
  type ReportResult,
  type ReviewExclusion,
  type ReviewExclusionKind,
  type Selection,
  type Source,
  type SourceCoverage,
  type SourceType,
  type TimeEntry,
  type Audience,
} from '../contracts.js';
import { stableId } from '../util/id.js';
import { applyGlobalSettingsPatch, DEFAULT_GLOBAL_SETTINGS, hydrateGlobalSettings, isValidTimezone } from '../settings/global.js';

interface ProfileRow {
  id: string; name: string; kind: ProfileKind; locale: Locale; timezone: string;
  working_days: string; holidays: string; authorized_roots: string; exclusions: string;
  client_boundary: string | null; checkpoint: string | null; join_minutes: number;
  no_diacritics: number; work_mode: WorkMode; active_client_id: string | null;
  active_project_id: string | null; created_at: string;
}
interface ClientRow {
  id: string; profile_id: string; name: string; code: string | null; color: string | null;
  created_at: string; updated_at: string;
}
interface ProjectRow {
  id: string; profile_id: string; client_id: string | null; name: string; code: string | null;
  color: string | null; role: string | null; created_at: string; updated_at: string;
}
interface SourceRow {
  id: string; profile_id: string; type: SourceType; locator: string; parser_version: string;
  enabled: number; hidden: number; import_cursor: string | null; coverage: string;
  last_error: string | null; created_at: string;
}
interface EvidenceRow {
  id: string; profile_id: string; source_id: string; native_id: string; timestamp: string;
  end_timestamp: string | null; actor: string | null; locator: string; digest: string;
  excerpt: string; evidence_type: string; title: string; project: string | null; client: string | null; issue: string | null;
  metadata: string; deleted: number; created_at: string;
}
interface ActivityRow {
  id: string; profile_id: string; title: string; original_title: string; title_ro: string | null; status: ActivityStatus;
  original_status: ActivityStatus; project: string | null; client: string | null;
  client_id: string | null; project_id: string | null; role: string | null; issue: string | null;
  confidence_reason: string; private: number; context: string | null; context_ro: string | null;
  blocker: string | null; blocker_ro: string | null;
  excluded: number; revision: number; created_at: string; updated_at: string;
}
interface TimeRow {
  id: string; activity_id: string; work_date: string; start_at: string | null; end_at: string | null;
  proposed_seconds: number | null; confirmed_seconds: number | null; origin: TimeEntry['origin'];
  overlap_state: TimeEntry['overlapState']; billability: Billability; revision: number;
  created_at: string; updated_at: string;
}
interface SelectionRow {
  id: string; profile_id: string; evidence_ids: string; evidence_parts: string;
  activity_revisions: string; window_start: string; window_end: string; created_at: string; expires_at: string;
}
interface AllocationRow {
  id: string; profile_id: string; time_entry_id: string; parent_id: string | null; entity: string | null;
  project: string | null; cost_center: string | null; work_type: string | null; phase: string | null;
  seconds: number; billability: Billability; budget_category: string | null; policy_version: string | null;
  suggestion: Allocation['suggestion']; review_state: 'PENDING_REVIEW'; rationale: string;
  approved_treatment: null; currency: string | null; estimated_cost: string | null; evidence_refs: string;
  created_at: string;
}
interface ProviderPreferenceRow {
  profile_id: string; provider_id: ProviderId; enabled: number; consented: number;
  locator: string | null; updated_at: string;
}
interface ReviewExclusionRow {
  id: string; profile_id: string; provider_id: ProviderId | null; kind: ReviewExclusionKind;
  value: string; created_at: string;
}

function parseJson<T>(value: string): T { return JSON.parse(value) as T; }
function mapProfile(row: ProfileRow): Profile {
  return {
    id: row.id, name: row.name, kind: row.kind, locale: row.locale, timezone: row.timezone,
    workingDays: parseJson(row.working_days), holidays: parseJson(row.holidays),
    authorizedRoots: parseJson(row.authorized_roots), exclusions: parseJson(row.exclusions),
    clientBoundary: row.client_boundary, checkpoint: row.checkpoint, joinMinutes: row.join_minutes,
    noDiacritics: Boolean(row.no_diacritics), workMode: row.work_mode,
    activeClientId: row.active_client_id, activeProjectId: row.active_project_id, createdAt: row.created_at,
  };
}
function mapClient(row: ClientRow): Client {
  return {
    id: row.id, profileId: row.profile_id, name: row.name, code: row.code, color: row.color,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
function mapProject(row: ProjectRow): Project {
  return {
    id: row.id, profileId: row.profile_id, clientId: row.client_id, name: row.name, code: row.code,
    color: row.color, role: row.role, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
function mapSource(row: SourceRow): Source {
  return {
    id: row.id, profileId: row.profile_id, type: row.type, locator: row.locator,
    parserVersion: row.parser_version, enabled: Boolean(row.enabled), hidden: Boolean(row.hidden),
    importCursor: row.import_cursor, coverage: parseJson(row.coverage), lastError: row.last_error,
    createdAt: row.created_at,
  };
}
function mapEvidence(row: EvidenceRow): Evidence {
  return {
    id: row.id, profileId: row.profile_id, sourceId: row.source_id, nativeId: row.native_id,
    timestamp: row.timestamp, endTimestamp: row.end_timestamp, actor: row.actor, locator: row.locator,
    digest: row.digest, excerpt: row.excerpt, evidenceType: row.evidence_type, title: row.title,
    project: row.project, client: row.client, issue: row.issue, metadata: parseJson(row.metadata), deleted: Boolean(row.deleted),
    createdAt: row.created_at,
  };
}
function mapActivity(row: ActivityRow): Activity {
  return {
    id: row.id, profileId: row.profile_id, title: row.title, originalTitle: row.original_title,
    titleRo: row.title_ro, status: row.status, originalStatus: row.original_status, project: row.project, client: row.client,
    clientId: row.client_id, projectId: row.project_id, role: row.role,
    issue: row.issue, confidenceReason: row.confidence_reason, private: Boolean(row.private),
    context: row.context, contextRo: row.context_ro, blocker: row.blocker, blockerRo: row.blocker_ro,
    excluded: Boolean(row.excluded), revision: row.revision,
    createdAt: row.created_at, updatedAt: row.updated_at, evidence: [], timeEntries: [],
  };
}
function mapTime(row: TimeRow): TimeEntry {
  return {
    id: row.id, activityId: row.activity_id, workDate: row.work_date, startAt: row.start_at,
    endAt: row.end_at, proposedSeconds: row.proposed_seconds, confirmedSeconds: row.confirmed_seconds,
    origin: row.origin, overlapState: row.overlap_state, billability: row.billability,
    revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
function mapSelection(row: SelectionRow): Selection {
  return {
    id: row.id, profileId: row.profile_id, evidenceIds: parseJson(row.evidence_ids),
    evidenceParts: parseJson(row.evidence_parts), activityRevisions: parseJson(row.activity_revisions),
    windowStart: row.window_start, windowEnd: row.window_end, createdAt: row.created_at, expiresAt: row.expires_at,
  };
}
function mapAllocation(row: AllocationRow): Allocation {
  return {
    id: row.id, profileId: row.profile_id, timeEntryId: row.time_entry_id, parentId: row.parent_id,
    entity: row.entity, project: row.project, costCenter: row.cost_center, workType: row.work_type,
    phase: row.phase, seconds: row.seconds, billability: row.billability, budgetCategory: row.budget_category,
    policyVersion: row.policy_version, suggestion: row.suggestion, reviewState: row.review_state,
    rationale: row.rationale, approvedTreatment: null, currency: row.currency,
    estimatedCost: row.estimated_cost, evidenceRefs: parseJson(row.evidence_refs),
  };
}
function mapProviderPreference(row: ProviderPreferenceRow): ProviderPreference {
  return {
    profileId: row.profile_id, providerId: row.provider_id, enabled: Boolean(row.enabled),
    consented: Boolean(row.consented), locator: row.locator, updatedAt: row.updated_at,
  };
}
function mapReviewExclusion(row: ReviewExclusionRow): ReviewExclusion {
  return {
    id: row.id, profileId: row.profile_id, providerId: row.provider_id, kind: row.kind,
    value: row.value, createdAt: row.created_at,
  };
}

export class Repository {
  readonly db: Sqlite;
  clock: () => string;

  constructor(db: Sqlite, clock: () => string = () => new Date().toISOString()) {
    this.db = db;
    this.clock = clock;
  }

  createProfile(input: {
    id: string; name?: string; kind?: ProfileKind; locale?: Locale; timezone: string;
    workingDays?: number[]; holidays?: string[]; authorizedRoots?: string[]; exclusions?: string[];
    clientBoundary?: string | null; noDiacritics?: boolean; workMode?: WorkMode;
  }): Profile {
    const existing = this.getProfile(input.id);
    if (existing) return existing;
    if (!isValidTimezone(input.timezone)) throw new Error(`Invalid timezone: ${input.timezone}`);
    const now = this.clock();
    const kind = input.kind ?? 'work';
    const workMode = input.workMode ?? (kind === 'client' ? 'outsourcing' : kind === 'personal' ? 'personal' : 'company_employee');
    this.db.prepare(`INSERT INTO profiles(
      id,name,kind,locale,timezone,working_days,holidays,authorized_roots,exclusions,client_boundary,
      checkpoint,join_minutes,no_diacritics,work_mode,active_client_id,active_project_id,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      input.id, input.name ?? input.id, kind, input.locale ?? 'en', input.timezone,
      JSON.stringify(input.workingDays ?? [1, 2, 3, 4, 5]), JSON.stringify(input.holidays ?? []),
      JSON.stringify(input.authorizedRoots ?? []), JSON.stringify(input.exclusions ?? []),
      input.clientBoundary ?? null, null, 10, input.noDiacritics ? 1 : 0, workMode, null, null, now,
    );
    return this.requireProfile(input.id);
  }

  getProfile(id: string): Profile | null {
    const row = this.db.prepare('SELECT * FROM profiles WHERE id=?').get(id) as ProfileRow | undefined;
    return row ? mapProfile(row) : null;
  }
  requireProfile(id: string): Profile {
    const profile = this.getProfile(id);
    if (!profile) throw new Error(`Profile not found: ${id}`);
    return profile;
  }
  listProfiles(): Profile[] {
    return (this.db.prepare('SELECT * FROM profiles ORDER BY id').all() as ProfileRow[]).map(mapProfile);
  }
  updateProfile(id: string, changes: Partial<Pick<Profile,
    'checkpoint' | 'authorizedRoots' | 'exclusions' | 'locale' | 'noDiacritics' | 'joinMinutes' | 'timezone'
    | 'name' | 'workMode' | 'activeClientId' | 'activeProjectId' | 'clientBoundary'
  >>): Profile {
    const current = this.requireProfile(id);
    if (changes.timezone !== undefined && !isValidTimezone(changes.timezone)) {
      throw new Error(`Invalid timezone: ${changes.timezone}`);
    }
    const activeClientId = changes.activeClientId === undefined ? current.activeClientId : changes.activeClientId;
    let activeProjectId = changes.activeProjectId === undefined ? current.activeProjectId : changes.activeProjectId;
    if (activeClientId !== null) this.requireClientForProfile(activeClientId, id);
    if (activeProjectId !== null) {
      const project = this.requireProjectForProfile(activeProjectId, id);
      if (activeClientId !== null && project.clientId !== null && project.clientId !== activeClientId) {
        throw new Error('Project does not belong to the active client');
      }
      if (activeClientId === null && project.clientId !== null) {
        // Selecting a project without an explicit client keeps the filter coherent.
        if (changes.activeClientId === undefined && changes.activeProjectId !== undefined) {
          this.requireClientForProfile(project.clientId, id);
          return this.updateProfile(id, { ...changes, activeClientId: project.clientId });
        }
      }
    }
    if (changes.activeClientId !== undefined && changes.activeClientId !== current.activeClientId && changes.activeProjectId === undefined) {
      if (activeProjectId !== null) {
        const project = this.requireProjectForProfile(activeProjectId, id);
        if (activeClientId === null || project.clientId !== activeClientId) activeProjectId = null;
      }
    }
    this.db.prepare(`UPDATE profiles SET checkpoint=?,authorized_roots=?,exclusions=?,locale=?,timezone=?,no_diacritics=?,join_minutes=?,
      name=?,work_mode=?,active_client_id=?,active_project_id=?,client_boundary=? WHERE id=?`).run(
      changes.checkpoint === undefined ? current.checkpoint : changes.checkpoint,
      JSON.stringify(changes.authorizedRoots ?? current.authorizedRoots),
      JSON.stringify(changes.exclusions ?? current.exclusions), changes.locale ?? current.locale,
      changes.timezone ?? current.timezone,
      (changes.noDiacritics ?? current.noDiacritics) ? 1 : 0, changes.joinMinutes ?? current.joinMinutes,
      changes.name ?? current.name, changes.workMode ?? current.workMode, activeClientId, activeProjectId,
      changes.clientBoundary === undefined ? current.clientBoundary : changes.clientBoundary, id,
    );
    return this.requireProfile(id);
  }

  getGlobalSettings(): GlobalSettings {
    const row = this.db.prepare('SELECT * FROM global_settings WHERE id=1').get() as {
      locale: string; theme: string; timezone: string | null; retention: string;
      provider_defaults: string; client_defaults: string; preferences?: string; updated_at: string;
    } | undefined;
    if (!row) {
      const initial = { ...DEFAULT_GLOBAL_SETTINGS, updatedAt: this.clock() };
      this.db.prepare(`INSERT OR IGNORE INTO global_settings(id,locale,theme,timezone,retention,provider_defaults,client_defaults,updated_at)
        VALUES (1,?,?,?,?,?,?,?)`).run(
        initial.locale, initial.theme, initial.timezone, JSON.stringify(initial.retention),
        JSON.stringify(initial.providerDefaults), JSON.stringify(initial.clientDefaults), initial.updatedAt,
      );
      return { ...initial, retention: { ...initial.retention }, preferences: { ...initial.preferences } };
    }
    return hydrateGlobalSettings({
      locale: row.locale, theme: row.theme, timezone: row.timezone, retention: row.retention,
      providerDefaults: row.provider_defaults, clientDefaults: row.client_defaults, preferences: row.preferences, updatedAt: row.updated_at,
    });
  }

  updateGlobalSettings(patch: unknown): GlobalSettings {
    const current = this.getGlobalSettings();
    const next = applyGlobalSettingsPatch(current, patch, this.clock());
    this.db.prepare(`UPDATE global_settings SET locale=?,theme=?,timezone=?,retention=?,provider_defaults=?,client_defaults=?,preferences=?,updated_at=? WHERE id=1`).run(
      next.locale, next.theme, next.timezone, JSON.stringify(next.retention),
      JSON.stringify(next.providerDefaults), JSON.stringify(next.clientDefaults), JSON.stringify(next.preferences), next.updatedAt,
    );
    return this.getGlobalSettings();
  }

  listClients(profileId: string): Client[] {
    this.requireProfile(profileId);
    return (this.db.prepare('SELECT * FROM clients WHERE profile_id=? ORDER BY name COLLATE NOCASE,id').all(profileId) as ClientRow[]).map(mapClient);
  }
  getClient(id: string): Client | null {
    const row = this.db.prepare('SELECT * FROM clients WHERE id=?').get(id) as ClientRow | undefined;
    return row ? mapClient(row) : null;
  }
  requireClient(id: string): Client {
    const client = this.getClient(id);
    if (!client) throw new Error(`Client not found: ${id}`);
    return client;
  }
  requireClientForProfile(id: string, profileId: string): Client {
    const client = this.getClient(id);
    if (!client) throw new Error(`Client not found: ${id}`);
    if (client.profileId !== profileId) throw new Error('Cross-profile client access rejected');
    return client;
  }
  findClientByName(profileId: string, name: string): Client | null {
    const normalized = name.trim().toLowerCase();
    if (!normalized) return null;
    const row = this.db.prepare('SELECT * FROM clients WHERE profile_id=? AND lower(name)=? ORDER BY id LIMIT 1').get(profileId, normalized) as ClientRow | undefined;
    return row ? mapClient(row) : null;
  }
  createClient(input: { profileId: string; id?: string; name: string; code?: string | null; color?: string | null }): Client {
    this.requireProfile(input.profileId);
    const name = input.name.trim();
    if (!name) throw new Error('Client name is required');
    const existing = this.findClientByName(input.profileId, name);
    if (existing) return existing;
    const id = input.id ?? stableId('client', input.profileId, name.toLowerCase());
    const clash = this.getClient(id);
    if (clash) {
      if (clash.profileId !== input.profileId) throw new Error('Cross-profile client access rejected');
      return clash;
    }
    const now = this.clock();
    this.db.prepare('INSERT INTO clients(id,profile_id,name,code,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(
      id, input.profileId, name, input.code?.trim() || null, input.color?.trim() || null, now, now,
    );
    this.audit(input.profileId, 'client', id, 'created', null, { name }, 'Client created');
    return this.requireClientForProfile(id, input.profileId);
  }
  updateClient(profileId: string, id: string, changes: { name?: string; code?: string | null; color?: string | null }): Client {
    const current = this.requireClientForProfile(id, profileId);
    const name = changes.name === undefined ? current.name : changes.name.trim();
    if (!name) throw new Error('Client name is required');
    if (changes.name !== undefined && name.toLowerCase() !== current.name.toLowerCase()) {
      const duplicate = this.findClientByName(profileId, name);
      if (duplicate && duplicate.id !== id) throw new Error('A client with this name already exists');
    }
    const next = {
      ...current, name,
      code: changes.code === undefined ? current.code : changes.code?.trim() || null,
      color: changes.color === undefined ? current.color : changes.color?.trim() || null,
      updatedAt: this.clock(),
    };
    this.db.transaction(() => {
      this.db.prepare('UPDATE clients SET name=?,code=?,color=?,updated_at=? WHERE id=? AND profile_id=?').run(
        next.name, next.code, next.color, next.updatedAt, id, profileId,
      );
      if (next.name !== current.name) {
        this.db.prepare('UPDATE activities SET client=?,revision=revision+1,updated_at=? WHERE profile_id=? AND client_id=?').run(
          next.name, next.updatedAt, profileId, id,
        );
        this.db.prepare('UPDATE profiles SET client_boundary=? WHERE id=? AND client_boundary=?').run(
          next.name, profileId, current.name,
        );
      }
      this.audit(profileId, 'client', id, 'client', current, next, 'User updated client');
      this.markReportsStale(profileId);
    })();
    return this.requireClientForProfile(id, profileId);
  }
  deleteClient(profileId: string, id: string): void {
    const current = this.requireClientForProfile(id, profileId);
    this.db.transaction(() => {
      this.db.prepare('UPDATE profiles SET active_client_id=NULL,active_project_id=NULL WHERE id=? AND active_client_id=?').run(profileId, id);
      this.db.prepare('DELETE FROM clients WHERE id=? AND profile_id=?').run(id, profileId);
      this.audit(profileId, 'client', id, 'deleted', current, null, 'User deleted client');
      this.markReportsStale(profileId);
    })();
  }

  listProjects(profileId: string, clientId?: string | null): Project[] {
    this.requireProfile(profileId);
    if (clientId) this.requireClientForProfile(clientId, profileId);
    const rows = clientId
      ? this.db.prepare('SELECT * FROM projects WHERE profile_id=? AND client_id=? ORDER BY name COLLATE NOCASE,id').all(profileId, clientId) as ProjectRow[]
      : this.db.prepare('SELECT * FROM projects WHERE profile_id=? ORDER BY name COLLATE NOCASE,id').all(profileId) as ProjectRow[];
    return rows.map(mapProject);
  }
  getProject(id: string): Project | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id=?').get(id) as ProjectRow | undefined;
    return row ? mapProject(row) : null;
  }
  requireProject(id: string): Project {
    const project = this.getProject(id);
    if (!project) throw new Error(`Project not found: ${id}`);
    return project;
  }
  requireProjectForProfile(id: string, profileId: string): Project {
    const project = this.getProject(id);
    if (!project) throw new Error(`Project not found: ${id}`);
    if (project.profileId !== profileId) throw new Error('Cross-profile project access rejected');
    return project;
  }
  findProjectByName(profileId: string, name: string, clientId?: string | null): Project | null {
    const normalized = name.trim().toLowerCase();
    if (!normalized) return null;
    const row = clientId
      ? this.db.prepare('SELECT * FROM projects WHERE profile_id=? AND lower(name)=? AND client_id=? ORDER BY id LIMIT 1').get(profileId, normalized, clientId) as ProjectRow | undefined
      : this.db.prepare('SELECT * FROM projects WHERE profile_id=? AND lower(name)=? ORDER BY id LIMIT 1').get(profileId, normalized) as ProjectRow | undefined;
    return row ? mapProject(row) : null;
  }
  createProject(input: {
    profileId: string; id?: string; clientId?: string | null; name: string; code?: string | null;
    color?: string | null; role?: string | null;
  }): Project {
    this.requireProfile(input.profileId);
    const name = input.name.trim();
    if (!name) throw new Error('Project name is required');
    const clientId = input.clientId ?? null;
    if (clientId !== null) this.requireClientForProfile(clientId, input.profileId);
    const existing = this.findProjectByName(input.profileId, name, clientId);
    if (existing) return existing;
    const id = input.id ?? stableId('project', input.profileId, clientId ?? '', name.toLowerCase());
    const clash = this.getProject(id);
    if (clash) {
      if (clash.profileId !== input.profileId) throw new Error('Cross-profile project access rejected');
      return clash;
    }
    const now = this.clock();
    this.db.prepare('INSERT INTO projects(id,profile_id,client_id,name,code,color,role,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(
      id, input.profileId, clientId, name, input.code?.trim() || null, input.color?.trim() || null,
      input.role?.trim() || null, now, now,
    );
    this.audit(input.profileId, 'project', id, 'created', null, { name, clientId }, 'Project created');
    return this.requireProjectForProfile(id, input.profileId);
  }
  updateProject(profileId: string, id: string, changes: {
    name?: string; clientId?: string | null; code?: string | null; color?: string | null; role?: string | null;
  }): Project {
    const current = this.requireProjectForProfile(id, profileId);
    const name = changes.name === undefined ? current.name : changes.name.trim();
    if (!name) throw new Error('Project name is required');
    const clientId = changes.clientId === undefined ? current.clientId : changes.clientId;
    if (clientId !== null) this.requireClientForProfile(clientId, profileId);
    if (changes.name !== undefined && name.toLowerCase() !== current.name.toLowerCase()) {
      const duplicate = this.findProjectByName(profileId, name, clientId);
      if (duplicate && duplicate.id !== id) throw new Error('A project with this name already exists for this client');
    }
    const next: Project = {
      ...current, name, clientId,
      code: changes.code === undefined ? current.code : changes.code?.trim() || null,
      color: changes.color === undefined ? current.color : changes.color?.trim() || null,
      role: changes.role === undefined ? current.role : changes.role?.trim() || null,
      updatedAt: this.clock(),
    };
    this.db.transaction(() => {
      this.db.prepare('UPDATE projects SET client_id=?,name=?,code=?,color=?,role=?,updated_at=? WHERE id=? AND profile_id=?').run(
        next.clientId, next.name, next.code, next.color, next.role, next.updatedAt, id, profileId,
      );
      if (next.name !== current.name) {
        this.db.prepare('UPDATE activities SET project=?,revision=revision+1,updated_at=? WHERE profile_id=? AND project_id=?').run(
          next.name, next.updatedAt, profileId, id,
        );
      }
      if (next.clientId !== current.clientId) {
        const client = next.clientId ? this.requireClientForProfile(next.clientId, profileId) : null;
        this.db.prepare('UPDATE activities SET client_id=?,client=COALESCE(?,client),revision=revision+1,updated_at=? WHERE profile_id=? AND project_id=?').run(
          next.clientId, client?.name ?? null, next.updatedAt, profileId, id,
        );
      }
      this.audit(profileId, 'project', id, 'project', current, next, 'User updated project');
      this.markReportsStale(profileId);
    })();
    return this.requireProjectForProfile(id, profileId);
  }
  deleteProject(profileId: string, id: string): void {
    const current = this.requireProjectForProfile(id, profileId);
    this.db.transaction(() => {
      this.db.prepare('UPDATE profiles SET active_project_id=NULL WHERE id=? AND active_project_id=?').run(profileId, id);
      this.db.prepare('DELETE FROM projects WHERE id=? AND profile_id=?').run(id, profileId);
      this.audit(profileId, 'project', id, 'deleted', current, null, 'User deleted project');
      this.markReportsStale(profileId);
    })();
  }
  ensureClientByName(profileId: string, name: string): Client | null {
    const trimmed = name.trim();
    if (!trimmed) return null;
    return this.findClientByName(profileId, trimmed) ?? this.createClient({ profileId, name: trimmed });
  }
  ensureProjectByName(profileId: string, name: string, clientId?: string | null): Project | null {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const exact = this.findProjectByName(profileId, trimmed, clientId ?? null);
    if (exact) return exact;
    const unlinked = this.findProjectByName(profileId, trimmed, null);
    if (unlinked) {
      if (clientId && unlinked.clientId === null) return this.updateProject(profileId, unlinked.id, { clientId });
      return unlinked;
    }
    return this.createProject({ profileId, name: trimmed, clientId: clientId ?? null });
  }

  upsertSource(input: { profileId: string; type: SourceType; locator: string; parserVersion: string; hidden?: boolean; enabled?: boolean }): Source {
    const id = stableId('src', input.profileId, input.type, input.locator);
    this.db.prepare(`INSERT INTO sources(id,profile_id,type,locator,parser_version,enabled,hidden,coverage,created_at)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(profile_id,type,locator) DO UPDATE SET parser_version=excluded.parser_version`).run(
      id, input.profileId, input.type, input.locator, input.parserVersion, input.enabled === false ? 0 : 1,
      input.hidden ? 1 : 0, JSON.stringify(emptyCoverage()), this.clock(),
    );
    return this.requireSource(id);
  }
  requireSource(id: string): Source {
    const row = this.db.prepare('SELECT * FROM sources WHERE id=?').get(id) as SourceRow | undefined;
    if (!row) throw new Error(`Source not found: ${id}`);
    return mapSource(row);
  }
  listSources(profileId: string): Source[] {
    return (this.db.prepare('SELECT * FROM sources WHERE profile_id=? ORDER BY type,locator').all(profileId) as SourceRow[]).map(mapSource);
  }
  updateSource(id: string, changes: { enabled?: boolean; coverage?: SourceCoverage; lastError?: string | null; importCursor?: string | null }): Source {
    const source = this.requireSource(id);
    this.db.prepare('UPDATE sources SET enabled=?,coverage=?,last_error=?,import_cursor=? WHERE id=?').run(
      (changes.enabled ?? source.enabled) ? 1 : 0, JSON.stringify(changes.coverage ?? source.coverage),
      changes.lastError === undefined ? source.lastError : changes.lastError,
      changes.importCursor === undefined ? source.importCursor : changes.importCursor, id,
    );
    return this.requireSource(id);
  }
  setSourcesEnabledByType(profileId: string, type: SourceType, enabled: boolean): number {
    const result = this.db.prepare('UPDATE sources SET enabled=? WHERE profile_id=? AND type=?').run(enabled ? 1 : 0, profileId, type);
    return result.changes;
  }

  listProviderPreferences(profileId: string): ProviderPreference[] {
    return (this.db.prepare('SELECT * FROM provider_preferences WHERE profile_id=? ORDER BY provider_id').all(profileId) as ProviderPreferenceRow[]).map(mapProviderPreference);
  }
  getProviderPreference(profileId: string, providerId: ProviderId): ProviderPreference | null {
    const row = this.db.prepare('SELECT * FROM provider_preferences WHERE profile_id=? AND provider_id=?').get(profileId, providerId) as ProviderPreferenceRow | undefined;
    return row ? mapProviderPreference(row) : null;
  }
  saveProviderPreference(input: {
    profileId: string; providerId: ProviderId; enabled: boolean; consented?: boolean; locator?: string | null;
  }): ProviderPreference {
    const existing = this.getProviderPreference(input.profileId, input.providerId);
    const now = this.clock();
    this.db.prepare(`INSERT INTO provider_preferences(profile_id,provider_id,enabled,consented,locator,updated_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT(profile_id,provider_id) DO UPDATE SET
      enabled=excluded.enabled,consented=excluded.consented,locator=excluded.locator,updated_at=excluded.updated_at`).run(
      input.profileId, input.providerId, input.enabled ? 1 : 0,
      (input.consented ?? existing?.consented ?? false) ? 1 : 0,
      input.locator === undefined ? existing?.locator ?? null : input.locator, now,
    );
    return this.getProviderPreference(input.profileId, input.providerId)!;
  }

  listReviewExclusions(profileId: string): ReviewExclusion[] {
    return (this.db.prepare('SELECT * FROM review_exclusions WHERE profile_id=? ORDER BY kind,value,id').all(profileId) as ReviewExclusionRow[]).map(mapReviewExclusion);
  }
  requireReviewExclusion(id: string): ReviewExclusion {
    const row = this.db.prepare('SELECT * FROM review_exclusions WHERE id=?').get(id) as ReviewExclusionRow | undefined;
    if (!row) throw new Error(`Review exclusion not found: ${id}`);
    return mapReviewExclusion(row);
  }
  addReviewExclusion(input: {
    profileId: string; providerId?: ProviderId | null; kind: ReviewExclusionKind; value: string;
  }): { exclusion: ReviewExclusion; duplicate: boolean } {
    const value = input.value.trim();
    const existing = this.db.prepare('SELECT * FROM review_exclusions WHERE profile_id=? AND kind=? AND lower(value)=lower(?)').get(
      input.profileId, input.kind, value,
    ) as ReviewExclusionRow | undefined;
    if (existing) return { exclusion: mapReviewExclusion(existing), duplicate: true };
    const id = stableId('excl', input.profileId, input.kind, value.toLowerCase());
    this.db.prepare('INSERT INTO review_exclusions(id,profile_id,provider_id,kind,value,created_at) VALUES (?,?,?,?,?,?)').run(
      id, input.profileId, input.providerId ?? null, input.kind, value, this.clock(),
    );
    return { exclusion: this.requireReviewExclusion(id), duplicate: false };
  }
  removeReviewExclusion(profileId: string, id: string): void {
    const exclusion = this.requireReviewExclusion(id);
    if (exclusion.profileId !== profileId) throw new Error('Cross-profile exclusion access rejected');
    this.db.prepare('DELETE FROM review_exclusions WHERE id=?').run(id);
  }

  upsertEvidence(input: Omit<Evidence, 'id' | 'deleted' | 'createdAt' | 'client'> & { client?: string | null }): { evidence: Evidence; duplicate: boolean } {
    const id = stableId('ev', input.profileId, input.sourceId, input.nativeId);
    const client = input.client ?? null;
    const existing = this.db.prepare('SELECT * FROM evidence WHERE id=?').get(id) as EvidenceRow | undefined;
    if (existing) {
      if (existing.digest === input.digest) return { evidence: mapEvidence(existing), duplicate: true };
      this.db.prepare(`UPDATE evidence SET timestamp=?,end_timestamp=?,actor=?,locator=?,digest=?,excerpt=?,evidence_type=?,title=?,project=?,client=?,issue=?,metadata=?,deleted=0 WHERE id=?`).run(
        input.timestamp, input.endTimestamp, input.actor, input.locator, input.digest, input.excerpt,
        input.evidenceType, input.title, input.project, client, input.issue, JSON.stringify(input.metadata), id,
      );
      return { evidence: this.requireEvidence(id), duplicate: false };
    }
    this.db.prepare(`INSERT INTO evidence(id,profile_id,source_id,native_id,timestamp,end_timestamp,actor,locator,digest,excerpt,evidence_type,title,project,client,issue,metadata,deleted,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`).run(
      id, input.profileId, input.sourceId, input.nativeId, input.timestamp, input.endTimestamp, input.actor,
      input.locator, input.digest, input.excerpt, input.evidenceType, input.title, input.project, client, input.issue,
      JSON.stringify(input.metadata), this.clock(),
    );
    return { evidence: this.requireEvidence(id), duplicate: false };
  }
  requireEvidence(id: string): Evidence {
    const row = this.db.prepare('SELECT * FROM evidence WHERE id=?').get(id) as EvidenceRow | undefined;
    if (!row) throw new Error(`Evidence not found: ${id}`);
    return mapEvidence(row);
  }
  listEvidence(profileId: string, includeDeleted = false): Evidence[] {
    const sql = `SELECT * FROM evidence WHERE profile_id=? ${includeDeleted ? '' : 'AND deleted=0'} ORDER BY timestamp,id`;
    return (this.db.prepare(sql).all(profileId) as EvidenceRow[]).map(mapEvidence);
  }
  deleteEvidence(profileId: string, evidenceId: string): void {
    const evidence = this.requireEvidence(evidenceId);
    if (evidence.profileId !== profileId) throw new Error('Cross-profile evidence access rejected');
    this.db.transaction(() => {
      const linked = this.db.prepare('SELECT activity_id FROM activity_evidence WHERE evidence_id=?').all(evidenceId) as Array<{ activity_id: string }>;
      const derived = (this.db.prepare('SELECT id FROM evidence WHERE profile_id=? AND json_extract(metadata,\'$.derivedFrom\')=?').all(profileId, evidenceId) as Array<{ id: string }>).map((row) => row.id);
      for (const id of [evidenceId, ...derived]) {
        const moreLinked = this.db.prepare('SELECT activity_id FROM activity_evidence WHERE evidence_id=?').all(id) as Array<{ activity_id: string }>;
        linked.push(...moreLinked);
        this.db.prepare('UPDATE evidence SET deleted=1,excerpt=\'\',metadata=\'{}\' WHERE id=?').run(id);
        this.db.prepare('DELETE FROM activity_evidence WHERE evidence_id=?').run(id);
      }
      for (const row of new Set(linked.map((item) => item.activity_id))) this.db.prepare('UPDATE activities SET revision=revision+1,updated_at=? WHERE id=?').run(this.clock(), row);
      this.markReportsStale(profileId);
      this.audit(profileId, 'evidence', evidenceId, 'deleted', false, true, 'User deleted evidence');
    })();
  }

  resolveActivityContext(profileId: string, input: {
    client?: string | null; project?: string | null; clientId?: string | null; projectId?: string | null; role?: string | null;
  }, current?: Activity): { client: string | null; project: string | null; clientId: string | null; projectId: string | null; role: string | null } {
    let clientId = input.clientId !== undefined ? input.clientId : (current?.clientId ?? null);
    let projectId = input.projectId !== undefined ? input.projectId : (current?.projectId ?? null);
    let client = input.client !== undefined ? (input.client?.trim() || null) : (current?.client ?? null);
    let project = input.project !== undefined ? (input.project?.trim() || null) : (current?.project ?? null);
    const role = input.role !== undefined ? (input.role?.trim() || null) : (current?.role ?? null);

    let clientEntity = clientId !== null ? this.requireClientForProfile(clientId, profileId) : null;
    let projectEntity = projectId !== null ? this.requireProjectForProfile(projectId, profileId) : null;

    if (input.clientId !== undefined && clientEntity) client = clientEntity.name;

    if (projectEntity && input.projectId !== undefined) {
      project = projectEntity.name;
      if (input.clientId === undefined && projectEntity.clientId !== null) {
        clientEntity = this.requireClientForProfile(projectEntity.clientId, profileId);
        clientId = clientEntity.id;
        client = clientEntity.name;
      }
    }
    if (input.clientId !== undefined && input.projectId === undefined && projectEntity
      && projectEntity.clientId !== null && projectEntity.clientId !== clientId) {
      projectId = null;
      projectEntity = null;
      if (input.project === undefined) project = null;
    }
    if (projectEntity && clientId !== null && projectEntity.clientId !== null && projectEntity.clientId !== clientId) {
      throw new Error('Project does not belong to client');
    }
    if (projectEntity && clientId === null && projectEntity.clientId !== null) {
      clientEntity = this.requireClientForProfile(projectEntity.clientId, profileId);
      clientId = clientEntity.id;
      client = clientEntity.name;
    }
    if (input.client !== undefined && input.clientId === undefined) {
      const matched = client ? this.findClientByName(profileId, client) : null;
      clientId = matched?.id ?? null;
      if (matched) client = matched.name;
    }
    if (input.project !== undefined && input.projectId === undefined) {
      const matched = project ? this.findProjectByName(profileId, project, clientId) ?? this.findProjectByName(profileId, project, null) : null;
      projectId = matched?.id ?? null;
      if (matched) {
        project = matched.name;
        if (clientId === null && matched.clientId !== null) {
          const owner = this.requireClientForProfile(matched.clientId, profileId);
          clientId = owner.id;
          client = owner.name;
        }
      }
    }
    if (input.clientId === null && input.client === undefined) client = null;
    if (input.projectId === null && input.project === undefined) project = null;
    return { client, project, clientId, projectId, role };
  }

  createActivity(input: {
    profileId: string; title: string; titleRo?: string | null; status?: ActivityStatus; project?: string | null; client?: string | null;
    clientId?: string | null; projectId?: string | null; role?: string | null;
    issue?: string | null; confidenceReason?: string; private?: boolean; context?: string | null; contextRo?: string | null;
    blocker?: string | null; blockerRo?: string | null; excluded?: boolean; stableKey?: string;
  }): Activity {
    const id = stableId('act', input.profileId, input.stableKey ?? `${input.title}\u001f${this.clock()}`);
    const now = this.clock();
    const context = this.resolveActivityContext(input.profileId, input);
    this.db.prepare(`INSERT INTO activities(id,profile_id,title,original_title,title_ro,status,original_status,project,client,client_id,project_id,role,issue,confidence_reason,private,context,context_ro,blocker,blocker_ro,excluded,revision,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`).run(
      id, input.profileId, input.title, input.title, input.titleRo ?? null, input.status ?? 'unknown', input.status ?? 'unknown',
      context.project, context.client, context.clientId, context.projectId, context.role, input.issue ?? null,
      input.confidenceReason ?? 'Manually added; no inference applied', input.private ? 1 : 0,
      input.context ?? null, input.contextRo ?? null, input.blocker ?? null, input.blockerRo ?? null,
      input.excluded ? 1 : 0, now, now,
    );
    return this.requireActivity(id);
  }
  requireActivity(id: string): Activity {
    const row = this.db.prepare('SELECT * FROM activities WHERE id=?').get(id) as ActivityRow | undefined;
    if (!row) throw new Error(`Activity not found: ${id}`);
    const activity = mapActivity(row);
    activity.evidence = (this.db.prepare(`SELECT e.* FROM evidence e JOIN activity_evidence ae ON ae.evidence_id=e.id
      WHERE ae.activity_id=? AND e.deleted=0 ORDER BY e.timestamp,e.id`).all(id) as EvidenceRow[]).map(mapEvidence);
    activity.timeEntries = (this.db.prepare('SELECT * FROM time_entries WHERE activity_id=? ORDER BY work_date,id').all(id) as TimeRow[]).map(mapTime);
    return activity;
  }
  listActivities(profileId: string): Activity[] {
    return (this.db.prepare('SELECT * FROM activities WHERE profile_id=? ORDER BY created_at,id').all(profileId) as ActivityRow[])
      .map((row) => this.requireActivity(row.id));
  }
  findActivityByEvidence(evidenceId: string): Activity | null {
    const row = this.db.prepare('SELECT activity_id FROM activity_evidence WHERE evidence_id=? LIMIT 1').get(evidenceId) as { activity_id: string } | undefined;
    return row ? this.requireActivity(row.activity_id) : null;
  }
  linkEvidence(activityId: string, evidenceId: string, partId = ''): void {
    const activity = this.requireActivity(activityId);
    const evidence = this.requireEvidence(evidenceId);
    if (activity.profileId !== evidence.profileId) throw new Error('Cross-profile evidence link rejected');
    this.db.prepare('INSERT OR IGNORE INTO activity_evidence(activity_id,evidence_id,part_id) VALUES (?,?,?)').run(activityId, evidenceId, partId);
  }
  updateActivity(id: string, changes: Partial<Pick<Activity, 'title' | 'titleRo' | 'status' | 'project' | 'client' | 'clientId' | 'projectId' | 'role' | 'issue' | 'private' | 'context' | 'contextRo' | 'blocker' | 'blockerRo' | 'excluded' | 'confidenceReason'>>, reason = 'User review'): Activity {
    const current = this.requireActivity(id);
    const context = this.resolveActivityContext(current.profileId, changes, current);
    const next = { ...current, ...changes, ...context, revision: current.revision + 1, updatedAt: this.clock() };
    if (changes.title !== undefined && changes.title !== current.title && changes.titleRo === undefined) {
      next.titleRo = null;
      next.contextRo = null;
      next.blockerRo = null;
    }
    this.db.transaction(() => {
      this.db.prepare(`UPDATE activities SET title=?,title_ro=?,status=?,project=?,client=?,client_id=?,project_id=?,role=?,issue=?,confidence_reason=?,private=?,context=?,context_ro=?,blocker=?,blocker_ro=?,excluded=?,revision=?,updated_at=? WHERE id=?`).run(
        next.title, next.titleRo, next.status, next.project, next.client, next.clientId ?? null, next.projectId ?? null, next.role ?? null,
        next.issue, next.confidenceReason, next.private ? 1 : 0, next.context, next.contextRo, next.blocker, next.blockerRo,
        next.excluded ? 1 : 0, next.revision, next.updatedAt, id,
      );
      this.audit(current.profileId, 'activity', id, 'activity', current, next, reason, next.revision);
      this.markReportsStale(current.profileId);
    })();
    return this.requireActivity(id);
  }
  mergeActivities(targetId: string, sourceId: string): Activity {
    const target = this.requireActivity(targetId);
    const source = this.requireActivity(sourceId);
    if (target.profileId !== source.profileId) throw new Error('Cross-profile merge rejected');
    if (target.client && source.client && target.client !== source.client) throw new Error('Conflicting clients prevent merging');
    if (target.clientId && source.clientId && target.clientId !== source.clientId) throw new Error('Conflicting clients prevent merging');
    this.db.transaction(() => {
      for (const evidence of source.evidence) this.linkEvidence(targetId, evidence.id);
      for (const entry of source.timeEntries) this.db.prepare('UPDATE time_entries SET activity_id=? WHERE id=?').run(targetId, entry.id);
      this.db.prepare('DELETE FROM activities WHERE id=?').run(sourceId);
      this.audit(target.profileId, 'activity', targetId, 'merged', source, target, 'User merged activities', target.revision + 1);
      this.db.prepare('UPDATE activities SET revision=revision+1,updated_at=? WHERE id=?').run(this.clock(), targetId);
      this.markReportsStale(target.profileId);
    })();
    return this.requireActivity(targetId);
  }
  splitActivityParts(sourceId: string, partIds: string[], title: string): Activity {
    const source = this.requireActivity(sourceId);
    if (source.evidence.length !== 1) throw new Error('Part split applies to an activity with one thread; use evidence split otherwise');
    const original = source.evidence[0];
    if (!original) throw new Error('Evidence is missing');
    const parts = original.metadata.parts ?? [];
    const selected = parts.filter((part) => partIds.includes(part.id));
    const remaining = parts.filter((part) => !partIds.includes(part.id));
    if (selected.length === 0 || remaining.length === 0) throw new Error('Split requires a non-empty proper subset of excerpts');
    if (new Set(partIds).size !== partIds.length) throw new Error('Duplicate excerpt IDs in split');
    const selectedHash = stableId('part', ...selected.map((part) => part.id));
    const derivedNativeId = `${original.nativeId}#split-${selectedHash}`;
    const selectedText = selected.map((part) => part.text).join('\n');
    const selectedIssue = /\b[A-Z][A-Z0-9]+-\d+\b/.exec(selectedText)?.[0] ?? null;
    const firstSelected = selected.map((part) => part.timestamp).sort()[0] ?? original.timestamp;
    const lastSelected = selected.map((part) => part.timestamp).sort().at(-1) ?? firstSelected;
    const firstRemaining = remaining.map((part) => part.timestamp).sort()[0] ?? original.timestamp;
    const lastRemaining = remaining.map((part) => part.timestamp).sort().at(-1) ?? firstRemaining;
    const created = this.createActivity({
      profileId: source.profileId, title, status: source.status, project: source.project, client: source.client,
      clientId: source.clientId ?? null, projectId: source.projectId ?? null, role: source.role ?? null,
      issue: selectedIssue, confidenceReason: 'User split selected excerpts from a multi-topic thread',
      private: source.private, context: source.context, blocker: source.blocker, excluded: source.excluded,
      stableKey: `part-split:${source.id}:${selectedHash}`,
    });
    this.db.transaction(() => {
      const derived = this.upsertEvidence({
        profileId: source.profileId, sourceId: original.sourceId, nativeId: derivedNativeId,
        timestamp: firstSelected, endTimestamp: lastSelected, actor: original.actor, locator: original.locator,
        digest: stableId('split-evidence', original.id, selectedHash), excerpt: selectedText.slice(0, 360),
        evidenceType: original.evidenceType, title: original.title, project: original.project, issue: selectedIssue,
        metadata: { ...original.metadata, parts: selected, derivedFrom: original.id },
      }).evidence;
      const remainingText = remaining.map((part) => part.text).join('\n');
      this.db.prepare('UPDATE evidence SET timestamp=?,end_timestamp=?,metadata=?,excerpt=?,digest=? WHERE id=?').run(
        firstRemaining, lastRemaining, JSON.stringify({ ...original.metadata, parts: remaining }),
        remainingText.slice(0, 360), stableId('remaining-evidence', original.id, remaining.map((part) => part.id).join(',')), original.id,
      );
      this.linkEvidence(created.id, derived.id);
      this.db.prepare('UPDATE activities SET revision=revision+1,updated_at=? WHERE id=?').run(this.clock(), sourceId);
      this.audit(source.profileId, 'activity', sourceId, 'split-parts', source, created, 'User split excerpts from one thread', source.revision + 1);
      this.markReportsStale(source.profileId);
    })();
    return this.requireActivity(created.id);
  }

  splitActivity(sourceId: string, evidenceIds: string[], title: string): Activity {
    const source = this.requireActivity(sourceId);
    if (evidenceIds.length === 0 || evidenceIds.length >= source.evidence.length) {
      throw new Error('Split requires a non-empty proper subset of evidence');
    }
    const selected = source.evidence.filter((item) => evidenceIds.includes(item.id));
    if (selected.length !== evidenceIds.length) throw new Error('Split evidence must belong to the source activity');
    const created = this.createActivity({
      profileId: source.profileId, title, status: source.status, project: source.project, client: source.client,
      clientId: source.clientId ?? null, projectId: source.projectId ?? null, role: source.role ?? null,
      issue: selected.find((item) => item.issue)?.issue ?? null, confidenceReason: 'User split from a multi-topic thread',
      private: source.private, context: source.context, blocker: source.blocker, excluded: source.excluded,
      stableKey: `${source.id}:split:${evidenceIds.sort().join(',')}`,
    });
    this.db.transaction(() => {
      for (const evidence of selected) {
        this.db.prepare('DELETE FROM activity_evidence WHERE activity_id=? AND evidence_id=?').run(sourceId, evidence.id);
        this.linkEvidence(created.id, evidence.id);
      }
      this.db.prepare('UPDATE activities SET revision=revision+1,updated_at=? WHERE id=?').run(this.clock(), sourceId);
      this.audit(source.profileId, 'activity', sourceId, 'split', source, created, 'User split activity', source.revision + 1);
      this.markReportsStale(source.profileId);
    })();
    return this.requireActivity(created.id);
  }

  addTimeEntry(input: {
    activityId: string; workDate: string; startAt?: string | null; endAt?: string | null;
    proposedSeconds?: number | null; confirmedSeconds?: number | null; origin: TimeEntry['origin']; billability?: Billability;
    stableKey?: string;
  }): TimeEntry {
    const activity = this.requireActivity(input.activityId);
    const id = stableId('time', activity.id, input.stableKey ?? `${input.workDate}:${this.clock()}`);
    const now = this.clock();
    this.db.prepare(`INSERT INTO time_entries(id,activity_id,work_date,start_at,end_at,proposed_seconds,confirmed_seconds,origin,overlap_state,billability,revision,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)`).run(
      id, activity.id, input.workDate, input.startAt ?? null, input.endAt ?? null,
      input.proposedSeconds ?? null, input.confirmedSeconds ?? null, input.origin,
      input.startAt && input.endAt ? 'NONE' : 'UNKNOWN', input.billability ?? 'UNDECIDED', now, now,
    );
    return this.requireTimeEntry(id);
  }
  requireTimeEntry(id: string): TimeEntry {
    const row = this.db.prepare('SELECT * FROM time_entries WHERE id=?').get(id) as TimeRow | undefined;
    if (!row) throw new Error(`Time entry not found: ${id}`);
    return mapTime(row);
  }
  updateTimeEntry(id: string, changes: Partial<Pick<TimeEntry, 'workDate' | 'startAt' | 'endAt' | 'confirmedSeconds' | 'billability' | 'overlapState'>>, reason = 'User confirmed time'): TimeEntry {
    const current = this.requireTimeEntry(id);
    const activity = this.requireActivity(current.activityId);
    const next = { ...current, ...changes, revision: current.revision + 1, updatedAt: this.clock() };
    this.db.transaction(() => {
      this.db.prepare(`UPDATE time_entries SET work_date=?,start_at=?,end_at=?,confirmed_seconds=?,billability=?,overlap_state=?,revision=?,updated_at=? WHERE id=?`).run(
        next.workDate, next.startAt, next.endAt, next.confirmedSeconds, next.billability, next.overlapState,
        next.revision, next.updatedAt, id,
      );
      this.audit(activity.profileId, 'time_entry', id, 'time_entry', current, next, reason, next.revision);
      this.markReportsStale(activity.profileId);
    })();
    return this.requireTimeEntry(id);
  }

  createSelection(input: { profileId: string; evidenceIds: string[]; evidenceParts?: Record<string, string[]>; windowStart: string; windowEnd: string }): Selection {
    const evidenceIds = [...new Set(input.evidenceIds)].sort();
    for (const id of evidenceIds) {
      const evidence = this.requireEvidence(id);
      if (evidence.profileId !== input.profileId || evidence.deleted) throw new Error('Selection contains unavailable or cross-profile evidence');
    }
    const activities = this.listActivities(input.profileId).filter((activity) => activity.evidence.some((item) => evidenceIds.includes(item.id)));
    const revisions = Object.fromEntries(activities.map((activity) => [activity.id, activity.revision]));
    const id = stableId('sel', input.profileId, JSON.stringify(evidenceIds), JSON.stringify(input.evidenceParts ?? {}), JSON.stringify(revisions), input.windowStart, input.windowEnd);
    const created = this.clock();
    const expires = new Date(new Date(created).getTime() + 24 * 60 * 60 * 1000).toISOString();
    this.db.prepare(`INSERT INTO selections(id,profile_id,evidence_ids,evidence_parts,activity_revisions,window_start,window_end,created_at,expires_at)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at`).run(
      id, input.profileId, JSON.stringify(evidenceIds), JSON.stringify(input.evidenceParts ?? {}), JSON.stringify(revisions),
      input.windowStart, input.windowEnd, created, expires,
    );
    return this.requireSelection(id, input.profileId);
  }
  requireSelection(id: string, profileId: string): Selection {
    const row = this.db.prepare('SELECT * FROM selections WHERE id=?').get(id) as SelectionRow | undefined;
    if (!row) throw new Error(`Selection not found: ${id}`);
    if (row.profile_id !== profileId) throw new Error('Cross-profile selection rejected');
    if (new Date(row.expires_at).getTime() <= new Date(this.clock()).getTime()) throw new Error('Selection expired; select evidence again');
    const selection = mapSelection(row);
    for (const [activityId, revision] of Object.entries(selection.activityRevisions)) {
      const activity = this.requireActivity(activityId);
      if (activity.revision !== revision) throw new Error(`Selection is stale for activity ${activityId}; review and reselect`);
    }
    return selection;
  }

  savePolicy(profileId: string, document: PolicyDocument): void {
    const id = stableId('policy', profileId, document.version);
    this.db.prepare('INSERT INTO policies(id,profile_id,version,document,created_at) VALUES (?,?,?,?,?) ON CONFLICT(profile_id,version) DO UPDATE SET document=excluded.document').run(
      id, profileId, document.version, JSON.stringify(document), this.clock(),
    );
    this.markReportsStale(profileId);
  }
  latestPolicy(profileId: string): PolicyDocument | null {
    const row = this.db.prepare('SELECT document FROM policies WHERE profile_id=? ORDER BY created_at DESC,version DESC LIMIT 1').get(profileId) as { document: string } | undefined;
    return row ? parseJson(row.document) : null;
  }
  replaceAllocations(profileId: string, allocations: Allocation[]): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM allocations WHERE profile_id=?').run(profileId);
      const statement = this.db.prepare(`INSERT INTO allocations(id,profile_id,time_entry_id,parent_id,entity,project,cost_center,work_type,phase,seconds,billability,budget_category,policy_version,suggestion,review_state,rationale,approved_treatment,currency,estimated_cost,evidence_refs,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const item of allocations) statement.run(
        item.id, profileId, item.timeEntryId, item.parentId, item.entity, item.project, item.costCenter,
        item.workType, item.phase, item.seconds, item.billability, item.budgetCategory, item.policyVersion,
        item.suggestion, 'PENDING_REVIEW', item.rationale, null, item.currency, item.estimatedCost,
        JSON.stringify(item.evidenceRefs), this.clock(),
      );
    })();
  }
  listAllocations(profileId: string): Allocation[] {
    return (this.db.prepare('SELECT * FROM allocations WHERE profile_id=? ORDER BY id').all(profileId) as AllocationRow[]).map(mapAllocation);
  }

  saveReport(input: {
    profileId: string; selectionId: string | null; audience: Audience; locale: Locale; format: OutputFormat;
    activityRevisions: Record<string, number>; windowStart: string; windowEnd: string; templateVersion: string;
    content: string; finalizedAt?: string | null;
  }): string {
    const id = stableId('report', input.profileId, input.selectionId ?? '', input.audience, input.locale, input.format, JSON.stringify(input.activityRevisions));
    // Regenerating the same output must not clear a day's "reviewed" mark, so finalized_at only ever gets set.
    this.db.prepare(`INSERT INTO reports(id,profile_id,selection_id,audience,locale,format,activity_revisions,window_start,window_end,template_version,finalized_at,content,stale,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?)
      ON CONFLICT(id) DO UPDATE SET template_version=excluded.template_version, content=excluded.content, stale=0,
        created_at=excluded.created_at, finalized_at=COALESCE(excluded.finalized_at, reports.finalized_at)`).run(
      id, input.profileId, input.selectionId, input.audience, input.locale, input.format,
      JSON.stringify(input.activityRevisions), input.windowStart, input.windowEnd, input.templateVersion,
      input.finalizedAt ?? null, input.content, this.clock(),
    );
    return id;
  }
  getReport(profileId: string, id: string): ReportResult | null {
    const row = this.db.prepare('SELECT * FROM reports WHERE profile_id=? AND id=?').get(profileId, id) as {
      id: string; profile_id: string; audience: Audience; locale: Locale; format: OutputFormat;
      window_start: string; window_end: string; template_version: string; finalized_at: string | null;
      content: string; stale: number;
    } | undefined;
    if (!row) return null;
    return {
      id: row.id, schemaVersion: SCHEMA_VERSION, profileId, audience: row.audience, locale: row.locale,
      format: row.format, templateVersion: row.template_version as ReportResult['templateVersion'],
      window: { start: row.window_start, end: row.window_end }, content: row.content, stale: Boolean(row.stale),
      finalizedAt: row.finalized_at, warnings: row.stale ? ['Underlying evidence or review data changed; regenerate this output.'] : [],
    };
  }
  latestReport(profileId: string, audience: Audience): ReportResult | null {
    const row = this.db.prepare('SELECT id FROM reports WHERE profile_id=? AND audience=? ORDER BY rowid DESC LIMIT 1').get(profileId, audience) as { id: string } | undefined;
    return row ? this.getReport(profileId, row.id) : null;
  }
  markReportsStale(profileId: string): void {
    this.db.prepare('UPDATE reports SET stale=1 WHERE profile_id=?').run(profileId);
  }

  saveDeliveryDraft(profileId: string, input: { issue: string; entryRevision: number; payloadDigest: string; payload: string }): void {
    const id = stableId('delivery', profileId, 'jira-local-draft', input.issue, String(input.entryRevision));
    this.db.prepare(`INSERT INTO deliveries(id,profile_id,destination,account,issue,entry_revision,payload_digest,approval_time,state,remote_id,error,payload,created_at)
      VALUES (?,?,?,?,?,?,?,NULL,'DRAFT',NULL,NULL,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,payload_digest=excluded.payload_digest`).run(
      id, profileId, 'jira-local-draft', null, input.issue, input.entryRevision, input.payloadDigest, input.payload, this.clock(),
    );
  }
  listDeliveries(profileId: string): Array<{ id: string; state: string; issue: string | null; payload: string }> {
    return this.db.prepare('SELECT id,state,issue,payload FROM deliveries WHERE profile_id=? ORDER BY id').all(profileId) as Array<{ id: string; state: string; issue: string | null; payload: string }>;
  }

  audit(profileId: string, entityType: string, entityId: string, field: string, previous: unknown, next: unknown, reason: string, revision?: number): void {
    const id = stableId('review', profileId, entityType, entityId, field, this.clock(), String(Math.random()));
    this.db.prepare(`INSERT INTO review_events(id,profile_id,actor,timestamp,entity_type,entity_id,changed_field,previous_value,new_value,reason,revision,undone)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,0)`).run(
      id, profileId, 'local-user', this.clock(), entityType, entityId, field,
      previous === undefined ? null : JSON.stringify(previous), next === undefined ? null : JSON.stringify(next),
      reason, revision ?? 0,
    );
  }
  undo(profileId: string): { undone: boolean; message: string } {
    const event = this.db.prepare(`SELECT * FROM review_events WHERE profile_id=? AND undone=0 AND entity_type IN ('activity','time_entry') ORDER BY timestamp DESC,rowid DESC LIMIT 1`).get(profileId) as {
      id: string; entity_type: string; entity_id: string; previous_value: string | null;
    } | undefined;
    if (!event?.previous_value) return { undone: false, message: 'Nothing to undo' };
    if (event.entity_type === 'activity') {
      const previous = parseJson<Activity>(event.previous_value);
      this.db.prepare(`UPDATE activities SET title=?,title_ro=?,status=?,project=?,client=?,client_id=?,project_id=?,role=?,issue=?,confidence_reason=?,private=?,context=?,context_ro=?,blocker=?,blocker_ro=?,excluded=?,revision=revision+1,updated_at=? WHERE id=?`).run(
        previous.title, previous.titleRo ?? null, previous.status, previous.project, previous.client,
        previous.clientId ?? null, previous.projectId ?? null, previous.role ?? null, previous.issue, previous.confidenceReason,
        previous.private ? 1 : 0, previous.context, previous.contextRo ?? null, previous.blocker, previous.blockerRo ?? null,
        previous.excluded ? 1 : 0, this.clock(), event.entity_id,
      );
    } else {
      const previous = parseJson<TimeEntry>(event.previous_value);
      this.db.prepare(`UPDATE time_entries SET work_date=?,start_at=?,end_at=?,confirmed_seconds=?,billability=?,overlap_state=?,revision=revision+1,updated_at=? WHERE id=?`).run(
        previous.workDate, previous.startAt, previous.endAt, previous.confirmedSeconds, previous.billability,
        previous.overlapState, this.clock(), event.entity_id,
      );
    }
    this.db.prepare('UPDATE review_events SET undone=1 WHERE id=?').run(event.id);
    this.markReportsStale(profileId);
    return { undone: true, message: 'Last review change undone' };
  }

  purgeProfile(profileId: string): void {
    this.requireProfile(profileId);
    this.db.prepare('DELETE FROM profiles WHERE id=?').run(profileId);
  }
}

export function emptyCoverage(): SourceCoverage {
  return { first: null, last: null, records: 0, warnings: [], quarantined: 0, partial: false };
}
