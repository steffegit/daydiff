import type {
  JiraAccount, JiraConnectionStatus, JiraDelivery, JiraDeliveryPayload, JiraDeliveryState,
  JiraPreflight, JiraValidationIssue, Profile, Selection,
} from '../contracts.js';
import { SCHEMA_VERSION } from '../contracts.js';
import type { Repository } from '../index/repository.js';
import { issueExists } from '../issues/catalog.js';
import { buildWorklogDrafts, selectionActivities } from '../reports/service.js';
import { digest, stableId } from '../util/id.js';
import {
  buildWorklogComment, describeJiraEnvironment, jiraConfigFromEnv, JiraApiError, JiraClient,
  type JiraConfig, type JiraIssue, type JiraWorklog,
} from './jira-client.js';

export class JiraWorkflowError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export interface JiraServiceOptions {
  repo: Repository;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  clientFactory?: () => JiraClient | null;
}

export interface JiraSubmissionResult {
  delivery: JiraDelivery;
  outcome: 'SUBMITTED' | 'UNKNOWN' | 'FAILED' | 'BLOCKED';
  error?: { code: string; message: string };
}

export interface JiraReconcileResult {
  delivery: JiraDelivery;
  outcome: 'SUBMITTED' | 'NOT_FOUND' | 'NO_CHANGE' | 'REMOTE_MATCH';
  message: string;
  remoteMatches: Array<{ id: string; issueKey: string; started: string; timeSpentSeconds: number; authorAccountId: string | null }>;
}

interface AccountRow {
  profile_id: string; site_url: string; account_id: string; display_name: string; email: string | null;
  time_zone: string | null; server_version: string | null; time_tracking_enabled: number; permissions: string; verified_at: string;
}
interface DeliveryRow {
  id: string; profile_id: string; delivery_key: string; destination: string; account_id: string; issue_key: string;
  time_entry_id: string; activity_id: string; entry_revision: number; work_date: string; started_at: string | null;
  duration_seconds: number; description: string; payload_digest: string; payload: string;
  operation: 'CREATE' | 'UPDATE'; parent_delivery_id: string | null; state: JiraDeliveryState;
  approval_time: string | null; approved_by: string | null; attempts: number; remote_id: string | null;
  remote_seconds: number | null; last_error_code: string | null; last_error: string | null;
  created_at: string; updated_at: string; submitted_at: string | null; reconciled_at: string | null;
}

function mapAccount(row: AccountRow): JiraAccount {
  return {
    profileId: row.profile_id, siteUrl: row.site_url, accountId: row.account_id, displayName: row.display_name,
    email: row.email, timeZone: row.time_zone, serverVersion: row.server_version,
    timeTrackingEnabled: Boolean(row.time_tracking_enabled), permissions: JSON.parse(row.permissions) as Record<string, boolean>,
    verifiedAt: row.verified_at,
  };
}

function mapDelivery(row: DeliveryRow): JiraDelivery {
  return {
    id: row.id, profileId: row.profile_id, deliveryKey: row.delivery_key, destination: row.destination,
    accountId: row.account_id, issueKey: row.issue_key, timeEntryId: row.time_entry_id, activityId: row.activity_id,
    entryRevision: row.entry_revision, workDate: row.work_date, startedAt: row.started_at,
    durationSeconds: row.duration_seconds, description: row.description, payloadDigest: row.payload_digest,
    payload: JSON.parse(row.payload) as JiraDeliveryPayload, operation: row.operation,
    parentDeliveryId: row.parent_delivery_id, state: row.state, approvalTime: row.approval_time,
    approvedBy: row.approved_by, attempts: row.attempts, remoteId: row.remote_id, remoteSeconds: row.remote_seconds,
    lastErrorCode: row.last_error_code, lastError: row.last_error, createdAt: row.created_at,
    updatedAt: row.updated_at, submittedAt: row.submitted_at, reconciledAt: row.reconciled_at,
  };
}

function sameInstant(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left || !right) return false;
  const a = new Date(left).getTime();
  const b = new Date(right).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1000;
}

function remoteMatch(worklog: JiraWorklog, issueKey: string, accountId: string, started: string, seconds: number): { id: string; issueKey: string; started: string; timeSpentSeconds: number; authorAccountId: string | null } | null {
  if (!worklog.id || !worklog.started || worklog.timeSpentSeconds !== seconds) return null;
  if (!sameInstant(worklog.started, started)) return null;
  if (worklog.author?.accountId !== accountId) return null;
  return { id: worklog.id, issueKey, started: worklog.started, timeSpentSeconds: worklog.timeSpentSeconds, authorAccountId: worklog.author?.accountId ?? null };
}

function accountIssues(account: JiraAccount): JiraValidationIssue[] {
  const issues: JiraValidationIssue[] = [];
  if (!account.timeTrackingEnabled) issues.push({ code: 'TIME_TRACKING_DISABLED', message: 'Jira time tracking is disabled for this site.' });
  if (!account.permissions.BROWSE_PROJECTS) issues.push({ code: 'BROWSE_PERMISSION_MISSING', message: 'Jira user lacks Browse Projects permission.' });
  if (!account.permissions.WORK_ON_ISSUES) issues.push({ code: 'WORK_PERMISSION_MISSING', message: 'Jira user lacks Work On Issues permission required for worklogs.' });
  return issues;
}

export class JiraService {
  readonly repo: Repository;
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetchImpl?: typeof fetch;
  private readonly clientFactory: () => JiraClient | null;

  constructor(options: JiraServiceOptions) {
    this.repo = options.repo;
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl;
    if (options.clientFactory) this.clientFactory = options.clientFactory;
    else {
      this.clientFactory = () => {
        const config: JiraConfig | null = jiraConfigFromEnv(this.env);
        return config ? new JiraClient({ ...config, ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}) }) : null;
      };
    }
  }

  private requireClient(): JiraClient {
    const client = this.clientFactory();
    if (!client) throw new JiraWorkflowError('JIRA_NOT_CONFIGURED', 'Jira is not configured. Set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN in the environment.');
    return client;
  }

  private getAccount(profileId: string): JiraAccount | null {
    const row = this.repo.db.prepare('SELECT * FROM jira_accounts WHERE profile_id=?').get(profileId) as AccountRow | undefined;
    return row ? mapAccount(row) : null;
  }

  private requireVerifiedAccount(profileId: string, client?: JiraClient): JiraAccount {
    const account = this.getAccount(profileId);
    if (!account) throw new JiraWorkflowError('JIRA_NOT_VERIFIED', 'Verify the Jira connection for this profile before preparing deliveries.');
    const issues = accountIssues(account);
    if (issues.length > 0) throw new JiraWorkflowError('JIRA_NOT_VERIFIED', issues.map((issue) => issue.message).join(' '));
    if (client && account.siteUrl !== client.baseUrl) throw new JiraWorkflowError('JIRA_SITE_CHANGED', 'Configured Jira site differs from the verified account. Verify the connection again.');
    return account;
  }

  connectionStatus(profileId: string): JiraConnectionStatus {
    this.repo.requireProfile(profileId);
    let environment: ReturnType<typeof describeJiraEnvironment> = null;
    try { environment = describeJiraEnvironment(this.env); } catch { environment = null; }
    const account = this.getAccount(profileId);
    const issues = account ? accountIssues(account) : [{ code: 'JIRA_NOT_VERIFIED', message: 'No verified Jira connection is stored for this profile.' }];
    const warnings: string[] = [];
    const profile = this.repo.requireProfile(profileId);
    if (account?.timeZone && account.timeZone !== profile.timezone) {
      warnings.push(`Jira user time zone ${account.timeZone} differs from profile time zone ${profile.timezone}; worklogs use the explicit reviewed started offset.`);
    }
    return {
      schemaVersion: SCHEMA_VERSION, profileId,
      environmentConfigured: Boolean(environment), baseUrl: environment?.baseUrl ?? account?.siteUrl ?? null,
      account, verified: Boolean(account && issues.length === 0), issues, warnings,
    };
  }

  async verifyConnection(profileId: string): Promise<JiraConnectionStatus> {
    const profile = this.repo.requireProfile(profileId);
    const client = this.requireClient();
    let myself; let serverInfo; let configuration; let permissionsResponse;
    try {
      [myself, serverInfo, configuration, permissionsResponse] = await Promise.all([
        client.getMyself(), client.getServerInfo(), client.getConfiguration(),
        client.getMyPermissions(['BROWSE_PROJECTS', 'WORK_ON_ISSUES']),
      ]);
    } catch (error) {
      if (error instanceof JiraApiError) throw new JiraWorkflowError(error.code, error.message);
      throw error;
    }
    const permissions = permissionsResponse.permissions ?? {};
    const browse = Boolean(permissions.BROWSE_PROJECTS?.havePermission);
    const work = Boolean(permissions.WORK_ON_ISSUES?.havePermission || permissions.WORK_ISSUE?.havePermission);
    const account: JiraAccount = {
      profileId, siteUrl: client.baseUrl, accountId: myself.accountId, displayName: myself.displayName,
      email: myself.emailAddress ?? null, timeZone: myself.timeZone ?? null, serverVersion: serverInfo.version ?? null,
      timeTrackingEnabled: Boolean(configuration.timeTrackingEnabled),
      permissions: { BROWSE_PROJECTS: browse, WORK_ON_ISSUES: work }, verifiedAt: this.repo.clock(),
    };
    this.repo.db.prepare(`INSERT INTO jira_accounts(profile_id,site_url,account_id,display_name,email,time_zone,server_version,time_tracking_enabled,permissions,verified_at)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(profile_id) DO UPDATE SET site_url=excluded.site_url,account_id=excluded.account_id,display_name=excluded.display_name,email=excluded.email,time_zone=excluded.time_zone,server_version=excluded.server_version,time_tracking_enabled=excluded.time_tracking_enabled,permissions=excluded.permissions,verified_at=excluded.verified_at`).run(
      profileId, account.siteUrl, account.accountId, account.displayName, account.email, account.timeZone,
      account.serverVersion, account.timeTrackingEnabled ? 1 : 0, JSON.stringify(account.permissions), account.verifiedAt,
    );
    const issues = accountIssues(account);
    if (myself.active === false) issues.push({ code: 'ACCOUNT_INACTIVE', message: 'Jira user account is not active.' });
    const warnings: string[] = [];
    if (serverInfo.baseUrl) {
      try {
        if (new URL(serverInfo.baseUrl).origin !== client.baseUrl) warnings.push(`Jira server reports site ${serverInfo.baseUrl}, which differs from configured ${client.baseUrl}.`);
      } catch { warnings.push('Jira serverInfo returned an invalid baseUrl.'); }
    }
    if (account.timeZone && account.timeZone !== profile.timezone) warnings.push(`Jira user time zone ${account.timeZone} differs from profile time zone ${profile.timezone}.`);
    if (myself.emailAddress && myself.emailAddress.toLowerCase() !== client.email.toLowerCase()) warnings.push('Jira account email differs from JIRA_EMAIL.');
    return {
      schemaVersion: SCHEMA_VERSION, profileId, environmentConfigured: true, baseUrl: client.baseUrl,
      account, verified: issues.length === 0, issues, warnings,
    };
  }

  async lookupIssue(profileId: string, issueKey: string): Promise<{ key: string; summary: string; projectKey: string; projectName: string; status: string; remainingEstimateSeconds: number | null; timeSpentSeconds: number | null; destination: string }> {
    this.repo.requireProfile(profileId);
    const client = this.requireClient();
    let issue: JiraIssue;
    try { issue = await client.getIssue(issueKey); }
    catch (error) {
      if (error instanceof JiraApiError) throw new JiraWorkflowError(error.code, error.message);
      throw error;
    }
    return {
      key: issue.key, summary: issue.fields.summary ?? '', projectKey: issue.fields.project?.key ?? '',
      projectName: issue.fields.project?.name ?? '', status: issue.fields.status?.name ?? '',
      remainingEstimateSeconds: issue.fields.timetracking?.remainingEstimateSeconds ?? null,
      timeSpentSeconds: issue.fields.timetracking?.timeSpentSeconds ?? null, destination: `jira:${client.baseUrl}`,
    };
  }

  async listRemoteWorklogs(profileId: string, issueKey: string): Promise<JiraWorklog[]> {
    this.repo.requireProfile(profileId);
    const client = this.requireClient();
    try { return await client.getWorklogs(issueKey); }
    catch (error) {
      if (error instanceof JiraApiError) throw new JiraWorkflowError(error.code, error.message);
      throw error;
    }
  }

  private event(deliveryId: string, profileId: string, event: string, detail?: unknown): void {
    this.repo.db.prepare('INSERT INTO jira_delivery_events(id,profile_id,delivery_id,timestamp,event,detail) VALUES (?,?,?,?,?,?)').run(
      stableId('jiraevt', deliveryId, event, this.repo.clock(), String(Math.random())), profileId, deliveryId,
      this.repo.clock(), event, detail === undefined ? null : JSON.stringify(detail),
    );
  }

  private getDeliveryRow(profileId: string, deliveryId: string): DeliveryRow {
    const row = this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE id=?').get(deliveryId) as DeliveryRow | undefined;
    if (!row) throw new JiraWorkflowError('DELIVERY_NOT_FOUND', `Jira delivery not found: ${deliveryId}`);
    if (row.profile_id !== profileId) throw new JiraWorkflowError('E_CROSS_PROFILE', 'Cross-profile Jira delivery access rejected');
    return row;
  }

  getDelivery(profileId: string, deliveryId: string): JiraDelivery {
    return mapDelivery(this.getDeliveryRow(profileId, deliveryId));
  }

  listDeliveries(profileId: string, state?: JiraDeliveryState): JiraDelivery[] {
    this.repo.requireProfile(profileId);
    const rows = state
      ? this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE profile_id=? AND state=? ORDER BY created_at,id').all(profileId, state) as DeliveryRow[]
      : this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE profile_id=? ORDER BY created_at,id').all(profileId) as DeliveryRow[];
    return rows.map(mapDelivery);
  }

  listEvents(profileId: string, deliveryId: string): Array<{ timestamp: string; event: string; detail: unknown }> {
    this.getDeliveryRow(profileId, deliveryId);
    const rows = this.repo.db.prepare('SELECT timestamp,event,detail FROM jira_delivery_events WHERE profile_id=? AND delivery_id=? ORDER BY rowid').all(profileId, deliveryId) as Array<{ timestamp: string; event: string; detail: string | null }>;
    return rows.map((row) => ({ timestamp: row.timestamp, event: row.event, detail: row.detail ? JSON.parse(row.detail) as unknown : null }));
  }

  createProposals(profileId: string, selectionId: string, locale?: 'en' | 'ro'): { deliveries: JiraDelivery[]; warnings: string[] } {
    const profile = this.repo.requireProfile(profileId);
    const selection: Selection = this.repo.requireSelection(selectionId, profileId);
    const client = this.requireClient();
    const account = this.requireVerifiedAccount(profileId, client);
    const destination = `jira:${client.baseUrl}`;
    const activities = selectionActivities(this.repo, profile, selection);
    const built = buildWorklogDrafts(this.repo, profile, activities, locale ?? profile.locale);
    const created: JiraDelivery[] = [];
    this.repo.db.transaction(() => {
      for (const draft of built.drafts) {
        const entry = this.repo.requireTimeEntry(draft.timeEntryId);
        const activity = this.repo.requireActivity(draft.activityId);
        if (entry.activityId !== activity.id) throw new JiraWorkflowError('INVALID_DRAFT', 'Worklog draft does not match its time entry activity.');
        const started = draft.started ?? entry.startAt ?? '';
        const payload: JiraDeliveryPayload = {
          issueKey: draft.issueKey, started, timeSpentSeconds: draft.durationSeconds,
          comment: buildWorklogComment(draft.description), adjustEstimate: 'leave',
        };
        const deliveryKey = stableId('jirakey', profileId, destination, account.accountId, draft.issueKey, entry.id, String(entry.revision), 'CREATE');
        const existing = this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE delivery_key=?').get(deliveryKey) as DeliveryRow | undefined;
        if (existing) { created.push(mapDelivery(existing)); continue; }
        const now = this.repo.clock();
        const id = stableId('jira', deliveryKey);
        const stale = this.repo.db.prepare("SELECT id FROM jira_deliveries WHERE profile_id=? AND time_entry_id=? AND operation='CREATE' AND state='DRAFT' AND delivery_key<>?").all(profileId, entry.id, deliveryKey) as Array<{ id: string }>;
        for (const old of stale) {
          this.repo.db.prepare("UPDATE jira_deliveries SET state='SUPERSEDED',updated_at=? WHERE id=?").run(now, old.id);
          this.event(old.id, profileId, 'SUPERSEDED', { reason: 'newer entry revision', replacementId: id });
        }
        const payloadDigest = digest(JSON.stringify(payload));
        this.repo.db.prepare(`INSERT INTO jira_deliveries(id,profile_id,delivery_key,destination,account_id,issue_key,time_entry_id,activity_id,entry_revision,work_date,started_at,duration_seconds,description,payload_digest,payload,operation,parent_delivery_id,state,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          id, profileId, deliveryKey, destination, account.accountId, draft.issueKey, entry.id, activity.id,
          entry.revision, entry.workDate, draft.started, draft.durationSeconds, draft.description, payloadDigest,
          JSON.stringify(payload), 'CREATE', null, 'DRAFT', now, now,
        );
        this.event(id, profileId, 'DRAFT_CREATED', { payloadDigest, issueKey: draft.issueKey, timeEntryId: entry.id, entryRevision: entry.revision });
        created.push(this.getDelivery(profileId, id));
      }
    })();
    return { deliveries: created, warnings: built.warnings };
  }

  private localValidation(delivery: JiraDelivery, profile: Profile): JiraValidationIssue[] {
    const issues: JiraValidationIssue[] = [];
    if (delivery.durationSeconds <= 0) issues.push({ code: 'NO_CONFIRMED_TIME', message: 'Only positive confirmed duration may leave the device.' });
    if (!delivery.startedAt || !delivery.payload.started) issues.push({ code: 'MISSING_START', message: 'A reviewed start time with offset is required; Daydiff never invents a start.' });
    else if (Number.isNaN(new Date(delivery.payload.started).getTime())) issues.push({ code: 'INVALID_START', message: 'Started timestamp is invalid.' });
    let entry; let activity;
    try { entry = this.repo.requireTimeEntry(delivery.timeEntryId); }
    catch { issues.push({ code: 'ENTRY_MISSING', message: 'Time entry no longer exists.' }); return issues; }
    try { activity = this.repo.requireActivity(delivery.activityId); }
    catch { issues.push({ code: 'ACTIVITY_MISSING', message: 'Activity no longer exists.' }); return issues; }
    if (activity.profileId !== profile.id || entry.activityId !== activity.id) issues.push({ code: 'CROSS_PROFILE', message: 'Delivery references data outside this profile.' });
    if (entry.revision !== delivery.entryRevision) issues.push({ code: 'ENTRY_CHANGED', message: 'Time entry changed after this draft was created; prepare a fresh draft or correction.' });
    if (entry.confirmedSeconds !== delivery.durationSeconds) issues.push({ code: 'DURATION_CHANGED', message: 'Confirmed duration no longer matches the delivery payload.' });
    if (activity.issue !== delivery.issueKey) issues.push({ code: 'ISSUE_CHANGED', message: 'Activity issue key no longer matches the delivery payload.' });
    if (activity.excluded || activity.private) issues.push({ code: 'ACTIVITY_EXCLUDED', message: 'Private or excluded activity cannot leave the device.' });
    if (!sameInstant(entry.startAt, delivery.startedAt)) issues.push({ code: 'START_CHANGED', message: 'Reviewed start time no longer matches the delivery payload.' });
    if (!entry.startAt || !entry.endAt) issues.push({ code: 'MISSING_START', message: 'Duration-only entry cannot be checked for overlap and requires a reviewed start and end.' });
    if (entry.overlapState === 'UNRESOLVED') issues.push({ code: 'OVERLAP_UNRESOLVED', message: 'Overlapping time must be assigned and reconciled before submission.' });
    if (entry.overlapState === 'UNKNOWN' && entry.startAt && entry.endAt) issues.push({ code: 'OVERLAP_UNKNOWN', message: 'Overlap state is unresolved for this entry.' });
    if (delivery.operation === 'UPDATE' && !delivery.remoteId) issues.push({ code: 'REMOTE_ID_MISSING', message: 'Correction is missing its target remote worklog ID.' });
    if (delivery.operation === 'CREATE' && !issueExists(this.repo, profile.id, delivery.issueKey)) {
      // A live Jira lookup during preflight can still verify the issue.
    }
    return [...new Map(issues.map((issue) => [`${issue.code}:${issue.message}`, issue])).values()];
  }

  async preflightDelivery(profileId: string, deliveryId: string): Promise<JiraPreflight> {
    const profile = this.repo.requireProfile(profileId);
    const delivery = this.getDelivery(profileId, deliveryId);
    const issues = this.localValidation(delivery, profile);
    const warnings: string[] = [];
    const remoteMatches: JiraPreflight['remoteMatches'] = [];
    let client: JiraClient | null = null;
    try { client = this.clientFactory(); } catch (error) {
      issues.push({ code: error instanceof JiraApiError ? error.code : 'JIRA_NOT_CONFIGURED', message: error instanceof Error ? error.message : 'Jira configuration invalid' });
    }
    if (!client) {
      issues.push({ code: 'JIRA_NOT_CONFIGURED', message: 'Jira credentials are not configured in the environment.' });
      return { deliveryId, eligible: false, issues, warnings, remoteMatches, destination: delivery.destination, payload: delivery.payload };
    }
    const account = this.getAccount(profileId);
    if (!account) issues.push({ code: 'JIRA_NOT_VERIFIED', message: 'Verify the Jira connection for this profile first.' });
    else {
      if (account.accountId !== delivery.accountId) issues.push({ code: 'ACCOUNT_MISMATCH', message: 'Verified Jira account differs from the delivery account.' });
      if (`jira:${client.baseUrl}` !== delivery.destination) issues.push({ code: 'DESTINATION_MISMATCH', message: 'Configured Jira site differs from the delivery destination.' });
      for (const issue of accountIssues(account)) issues.push(issue);
    }
    if (delivery.payload.issueKey !== delivery.issueKey) issues.push({ code: 'PAYLOAD_MISMATCH', message: 'Payload issue key does not match delivery issue key.' });
    let issueSummary: JiraPreflight['issue'];
    try {
      const configuration = await client.getConfiguration();
      if (!configuration.timeTrackingEnabled) issues.push({ code: 'TIME_TRACKING_DISABLED', message: 'Jira time tracking is disabled.' });
      const issue = await client.getIssue(delivery.issueKey);
      const projectKey = issue.fields.project?.key ?? '';
      const permissions = await client.getMyPermissions(['BROWSE_PROJECTS', 'WORK_ON_ISSUES'], projectKey || undefined);
      const browse = Boolean(permissions.permissions?.BROWSE_PROJECTS?.havePermission);
      const work = Boolean(permissions.permissions?.WORK_ON_ISSUES?.havePermission || permissions.permissions?.WORK_ISSUE?.havePermission);
      if (!browse) issues.push({ code: 'BROWSE_PERMISSION_MISSING', message: `Jira user lacks Browse Projects permission for ${delivery.issueKey}.` });
      if (!work) issues.push({ code: 'WORK_PERMISSION_MISSING', message: `Jira user lacks Work On Issues permission for ${delivery.issueKey}.` });
      issueSummary = {
        key: issue.key, summary: issue.fields.summary ?? '', projectKey, projectName: issue.fields.project?.name ?? '',
        remainingEstimateSeconds: issue.fields.timetracking?.remainingEstimateSeconds ?? null,
        timeSpentSeconds: issue.fields.timetracking?.timeSpentSeconds ?? null,
      };
      const worklogs = await client.getWorklogs(delivery.issueKey);
      if (delivery.operation === 'UPDATE') {
        const target = worklogs.find((worklog) => worklog.id === delivery.remoteId);
        if (!target) issues.push({ code: 'REMOTE_WORKLOG_MISSING', message: `Remote worklog ${delivery.remoteId ?? '(none)'} was not found on ${delivery.issueKey}.` });
        else if (target.timeSpentSeconds === delivery.payload.timeSpentSeconds && sameInstant(target.started, delivery.payload.started)) {
          warnings.push('The remote worklog already has the correction duration and start time.');
        }
      }
      for (const worklog of worklogs) {
        if (delivery.operation === 'UPDATE' && worklog.id === delivery.remoteId) continue;
        const match = remoteMatch(worklog, delivery.issueKey, delivery.accountId, delivery.payload.started, delivery.payload.timeSpentSeconds);
        if (match) remoteMatches.push(match);
      }
      if (remoteMatches.length > 0) {
        issues.push({ code: 'REMOTE_MATCH', message: `Likely existing remote worklog ${remoteMatches[0]?.id} has the same author, start and duration on ${delivery.issueKey}; reconcile or review before posting.` });
      }
      if (delivery.operation === 'CREATE' && !issueExists(this.repo, profileId, delivery.issueKey)) warnings.push('Issue is not in the local catalog; live Jira lookup verified it during preflight.');
    } catch (error) {
      if (error instanceof JiraApiError) {
        const code = error.code === 'NOT_FOUND' ? 'ISSUE_NOT_FOUND' : error.code;
        issues.push({ code, message: error.message });
      } else {
        issues.push({ code: 'JIRA_REQUEST_FAILED', message: error instanceof Error ? error.message : 'Jira preflight failed' });
      }
    }
    return {
      deliveryId, eligible: issues.length === 0, issues, warnings, remoteMatches,
      ...(issueSummary ? { issue: issueSummary } : {}), destination: delivery.destination, payload: delivery.payload,
    };
  }

  private updateState(deliveryId: string, fields: Partial<Record<'state' | 'approval_time' | 'approved_by' | 'remote_id' | 'remote_seconds' | 'last_error_code' | 'last_error' | 'reconciled_at' | 'submitted_at' | 'updated_at', string | number | null>>): void {
    const keys = Object.keys(fields);
    if (keys.length === 0) return;
    const assignments = keys.map((key) => `${key}=?`).join(',');
    const values = Object.values(fields);
    this.repo.db.prepare(`UPDATE jira_deliveries SET ${assignments} WHERE id=?`).run(...values, deliveryId);
  }

  async approveDelivery(profileId: string, deliveryId: string, approver = 'local-user'): Promise<JiraDelivery> {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (delivery.state !== 'DRAFT') throw new JiraWorkflowError('INVALID_STATE', `Only DRAFT deliveries can be approved (current state ${delivery.state}).`);
    const preflight = await this.preflightDelivery(profileId, deliveryId);
    if (!preflight.eligible) {
      const message = preflight.issues.map((issue) => `${issue.code}: ${issue.message}`).join(' | ');
      this.updateState(deliveryId, { last_error_code: preflight.issues[0]?.code ?? 'PREFLIGHT_FAILED', last_error: message, updated_at: this.repo.clock() });
      this.event(deliveryId, profileId, 'APPROVAL_BLOCKED', { issues: preflight.issues });
      throw new JiraWorkflowError('PREFLIGHT_FAILED', message);
    }
    const now = this.repo.clock();
    this.repo.db.transaction(() => {
      const result = this.repo.db.prepare("UPDATE jira_deliveries SET state='APPROVED',approval_time=?,approved_by=?,last_error_code=NULL,last_error=NULL,updated_at=? WHERE id=? AND profile_id=? AND state='DRAFT'").run(now, approver, now, deliveryId, profileId);
      if (result.changes !== 1) throw new JiraWorkflowError('INVALID_STATE', 'Delivery state changed before approval.');
      this.event(deliveryId, profileId, 'APPROVED', { approvedBy: approver, payloadDigest: delivery.payloadDigest, destination: delivery.destination, issueKey: delivery.issueKey, started: delivery.payload.started, timeSpentSeconds: delivery.payload.timeSpentSeconds });
    })();
    return this.getDelivery(profileId, deliveryId);
  }

  async submitDelivery(profileId: string, deliveryId: string): Promise<JiraSubmissionResult> {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (delivery.state === 'UNKNOWN' || delivery.state === 'SENDING') {
      throw new JiraWorkflowError('RECONCILE_REQUIRED', 'Delivery outcome is unknown. Reconcile with Jira before any retry.');
    }
    if (delivery.state !== 'APPROVED') {
      throw new JiraWorkflowError('APPROVAL_REQUIRED', `Delivery must be APPROVED by a human before submission (current state ${delivery.state}).`);
    }
    const client = this.requireClient();
    const preflight = await this.preflightDelivery(profileId, deliveryId);
    if (!preflight.eligible) {
      const message = preflight.issues.map((issue) => `${issue.code}: ${issue.message}`).join(' | ');
      this.updateState(deliveryId, { last_error_code: preflight.issues[0]?.code ?? 'PREFLIGHT_FAILED', last_error: message, updated_at: this.repo.clock() });
      this.event(deliveryId, profileId, 'PREFLIGHT_BLOCKED', { issues: preflight.issues });
      return { delivery: this.getDelivery(profileId, deliveryId), outcome: 'BLOCKED', error: { code: preflight.issues[0]?.code ?? 'PREFLIGHT_FAILED', message } };
    }
    const now = this.repo.clock();
    let claimed = false;
    this.repo.db.transaction(() => {
      const result = this.repo.db.prepare("UPDATE jira_deliveries SET state='SENDING',attempts=attempts+1,submitted_at=?,updated_at=?,last_error_code=NULL,last_error=NULL WHERE id=? AND profile_id=? AND state='APPROVED'").run(now, now, deliveryId, profileId);
      if (result.changes === 1) {
        claimed = true;
        this.event(deliveryId, profileId, 'SENDING', { attempt: delivery.attempts + 1, payloadDigest: delivery.payloadDigest });
      }
    })();
    if (!claimed) throw new JiraWorkflowError('SUBMIT_IN_PROGRESS', 'Delivery was already claimed by another submission.');
    try {
      let worklog: JiraWorklog;
      if (delivery.operation === 'UPDATE') {
        if (!delivery.remoteId) throw new JiraApiError('VALIDATION', 'Correction is missing remote worklog ID');
        worklog = await client.updateWorklog(delivery.issueKey, delivery.remoteId, delivery.payload);
      } else {
        worklog = await client.addWorklog(delivery.issueKey, delivery.payload);
      }
      const done = this.repo.clock();
      const remoteId = worklog.id ?? delivery.remoteId;
      if (!remoteId) throw new JiraApiError('SERVER_ERROR', 'Jira accepted the request without returning a worklog ID');
      this.repo.db.transaction(() => {
        this.updateState(deliveryId, {
          state: 'SUBMITTED', remote_id: remoteId, remote_seconds: worklog.timeSpentSeconds ?? delivery.durationSeconds,
          reconciled_at: done, updated_at: done, last_error_code: null, last_error: null,
        });
        this.event(deliveryId, profileId, 'SUBMITTED', { remoteId, operation: delivery.operation, timeSpentSeconds: delivery.durationSeconds });
        if (delivery.operation === 'UPDATE' && delivery.parentDeliveryId) {
          this.repo.db.prepare("UPDATE jira_deliveries SET state='SUPERSEDED',updated_at=? WHERE id=? AND profile_id=?").run(done, delivery.parentDeliveryId, profileId);
          this.event(delivery.parentDeliveryId, profileId, 'SUPERSEDED_BY_CORRECTION', { correctionDeliveryId: deliveryId });
        }
      })();
      return { delivery: this.getDelivery(profileId, deliveryId), outcome: 'SUBMITTED' };
    } catch (error) {
      const failure = error instanceof JiraApiError ? error : new JiraApiError('NETWORK', error instanceof Error ? error.message : 'Unknown network failure');
      const unknown = ['TIMEOUT', 'NETWORK', 'SERVER_ERROR'].includes(failure.code);
      const failedAt = this.repo.clock();
      const state: JiraDeliveryState = unknown ? 'UNKNOWN' : 'FAILED';
      this.updateState(deliveryId, {
        state, last_error_code: failure.code, last_error: failure.message, updated_at: failedAt,
        ...(unknown ? {} : { reconciled_at: failedAt }),
      });
      this.event(deliveryId, profileId, unknown ? 'OUTCOME_UNKNOWN' : 'FAILED', { code: failure.code, message: failure.message, status: failure.status, retryAfter: failure.retryAfter });
      return { delivery: this.getDelivery(profileId, deliveryId), outcome: unknown ? 'UNKNOWN' : 'FAILED', error: { code: failure.code, message: failure.message } };
    }
  }

  async reconcileDelivery(profileId: string, deliveryId: string, options: { linkExisting?: boolean } = {}): Promise<JiraReconcileResult> {
    const delivery = this.getDelivery(profileId, deliveryId);
    const client = this.requireClient();
    if (delivery.state === 'SUBMITTED') {
      return { delivery, outcome: 'NO_CHANGE', message: `Already submitted with remote worklog ${delivery.remoteId}.`, remoteMatches: [] };
    }
    if (!['UNKNOWN', 'SENDING', 'FAILED', 'APPROVED', 'DRAFT'].includes(delivery.state)) {
      throw new JiraWorkflowError('INVALID_STATE', `Delivery in state ${delivery.state} cannot be reconciled.`);
    }
    let worklogs: JiraWorklog[];
    try { worklogs = await client.getWorklogs(delivery.issueKey); }
    catch (error) {
      if (error instanceof JiraApiError) throw new JiraWorkflowError(error.code, error.message);
      throw error;
    }
    const matches: JiraReconcileResult['remoteMatches'] = [];
    if (delivery.operation === 'UPDATE') {
      const target = worklogs.find((worklog) => worklog.id === delivery.remoteId);
      if (target && target.timeSpentSeconds === delivery.payload.timeSpentSeconds && sameInstant(target.started, delivery.payload.started) && target.author?.accountId === delivery.accountId) {
        matches.push({ id: target.id, issueKey: delivery.issueKey, started: target.started ?? delivery.payload.started, timeSpentSeconds: target.timeSpentSeconds ?? 0, authorAccountId: target.author?.accountId ?? null });
      }
    } else {
      for (const worklog of worklogs) {
        const match = remoteMatch(worklog, delivery.issueKey, delivery.accountId, delivery.payload.started, delivery.payload.timeSpentSeconds);
        if (match) matches.push(match);
      }
    }
    const now = this.repo.clock();
    if (matches.length > 0) {
      if ((delivery.state === 'APPROVED' || delivery.state === 'DRAFT') && !options.linkExisting) {
        this.updateState(deliveryId, { last_error_code: 'REMOTE_MATCH', last_error: `Likely existing remote worklog ${matches[0]?.id}; review and link explicitly or discard.`, updated_at: now });
        return { delivery: this.getDelivery(profileId, deliveryId), outcome: 'REMOTE_MATCH', message: `Found ${matches.length} likely remote match(es); nothing was posted. Re-run with linkExisting to link the matched record.`, remoteMatches: matches };
      }
      const match = matches[0]!;
      this.repo.db.transaction(() => {
        this.updateState(deliveryId, {
          state: 'SUBMITTED', remote_id: match.id, remote_seconds: match.timeSpentSeconds, reconciled_at: now,
          updated_at: now, last_error_code: null, last_error: null,
        });
        this.event(deliveryId, profileId, delivery.state === 'APPROVED' || delivery.state === 'DRAFT' ? 'LINKED_EXISTING' : 'RECONCILED_FOUND', { remoteId: match.id });
        if (delivery.operation === 'UPDATE' && delivery.parentDeliveryId) {
          this.repo.db.prepare("UPDATE jira_deliveries SET state='SUPERSEDED',updated_at=? WHERE id=? AND profile_id=?").run(now, delivery.parentDeliveryId, profileId);
          this.event(delivery.parentDeliveryId, profileId, 'SUPERSEDED_BY_CORRECTION', { correctionDeliveryId: deliveryId });
        }
      })();
      return { delivery: this.getDelivery(profileId, deliveryId), outcome: 'SUBMITTED', message: `Reconciled with remote worklog ${match.id}; no new worklog was posted.`, remoteMatches: matches };
    }
    if (delivery.state === 'UNKNOWN' || delivery.state === 'SENDING') {
      this.updateState(deliveryId, {
        state: 'FAILED', last_error_code: 'NO_REMOTE_MATCH', reconciled_at: now, updated_at: now,
        last_error: 'Reconciliation found no matching remote worklog. Delivery was not retried; reopen and obtain fresh approval before retrying.',
      });
      this.event(deliveryId, profileId, 'RECONCILED_NOT_FOUND', {});
      return { delivery: this.getDelivery(profileId, deliveryId), outcome: 'NOT_FOUND', message: 'No matching remote worklog was found. Marked FAILED; reopen and obtain fresh approval before any retry.', remoteMatches: [] };
    }
    return { delivery, outcome: 'NO_CHANGE', message: 'No matching remote worklog was found; state was not changed.', remoteMatches: [] };
  }

  reopenDelivery(profileId: string, deliveryId: string): JiraDelivery {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (delivery.state === 'UNKNOWN' || delivery.state === 'SENDING') throw new JiraWorkflowError('RECONCILE_REQUIRED', 'Reconcile an UNKNOWN or SENDING delivery before reopening.');
    if (delivery.state !== 'FAILED') throw new JiraWorkflowError('INVALID_STATE', `Only FAILED deliveries can be reopened (current state ${delivery.state}).`);
    const now = this.repo.clock();
    this.repo.db.transaction(() => {
      this.repo.db.prepare("UPDATE jira_deliveries SET state='DRAFT',approval_time=NULL,approved_by=NULL,last_error_code=NULL,last_error=NULL,updated_at=? WHERE id=? AND profile_id=? AND state='FAILED'").run(now, deliveryId, profileId);
      this.event(deliveryId, profileId, 'REOPENED', { requiresFreshApproval: true });
    })();
    return this.getDelivery(profileId, deliveryId);
  }

  discardDelivery(profileId: string, deliveryId: string): JiraDelivery {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (!['DRAFT', 'APPROVED', 'FAILED', 'REJECTED'].includes(delivery.state)) throw new JiraWorkflowError('INVALID_STATE', `Delivery in state ${delivery.state} cannot be discarded.`);
    if (delivery.state === 'REJECTED') return delivery;
    const now = this.repo.clock();
    this.repo.db.transaction(() => {
      this.repo.db.prepare("UPDATE jira_deliveries SET state='REJECTED',updated_at=? WHERE id=? AND profile_id=?").run(now, deliveryId, profileId);
      this.event(deliveryId, profileId, 'DISCARDED', { previousState: delivery.state });
    })();
    return this.getDelivery(profileId, deliveryId);
  }

  createCorrection(profileId: string, parentDeliveryId: string, locale?: 'en' | 'ro'): JiraDelivery {
    const profile = this.repo.requireProfile(profileId);
    const parent = this.getDelivery(profileId, parentDeliveryId);
    if (parent.state !== 'SUBMITTED') throw new JiraWorkflowError('INVALID_STATE', 'Only a SUBMITTED delivery can be corrected.');
    const client = this.requireClient();
    const account = this.requireVerifiedAccount(profileId, client);
    if (account.accountId !== parent.accountId || `jira:${client.baseUrl}` !== parent.destination) {
      throw new JiraWorkflowError('ACCOUNT_MISMATCH', 'Current verified Jira account/site differs from the submitted delivery.');
    }
    const entry = this.repo.requireTimeEntry(parent.timeEntryId);
    const activity = this.repo.requireActivity(parent.activityId);
    if (entry.revision === parent.entryRevision && activity.title === parent.description) {
      throw new JiraWorkflowError('NO_CHANGES', 'No reviewed time or activity changes exist to send as a correction.');
    }
    const description = (locale ?? profile.locale) === 'ro' ? activity.titleRo ?? activity.title : activity.title;
    const started = entry.startAt ?? '';
    const payload: JiraDeliveryPayload = {
      issueKey: activity.issue ?? parent.issueKey, started, timeSpentSeconds: entry.confirmedSeconds ?? 0,
      comment: buildWorklogComment(description), adjustEstimate: 'leave',
    };
    const destination = `jira:${client.baseUrl}`;
    const deliveryKey = stableId('jirakey', profileId, destination, account.accountId, parent.issueKey, entry.id, String(entry.revision), 'UPDATE', parent.id);
    const existing = this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE delivery_key=?').get(deliveryKey) as DeliveryRow | undefined;
    if (existing) return mapDelivery(existing);
    const now = this.repo.clock();
    const id = stableId('jira', deliveryKey);
    this.repo.db.transaction(() => {
      this.repo.db.prepare(`INSERT INTO jira_deliveries(id,profile_id,delivery_key,destination,account_id,issue_key,time_entry_id,activity_id,entry_revision,work_date,started_at,duration_seconds,description,payload_digest,payload,operation,parent_delivery_id,state,remote_id,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, profileId, deliveryKey, destination, account.accountId, activity.issue ?? parent.issueKey, entry.id, activity.id,
        entry.revision, entry.workDate, entry.startAt, entry.confirmedSeconds ?? 0, description, digest(JSON.stringify(payload)),
        JSON.stringify(payload), 'UPDATE', parent.id, 'DRAFT', parent.remoteId, now, now,
      );
      this.event(id, profileId, 'CORRECTION_CREATED', { parentDeliveryId: parent.id, targetRemoteId: parent.remoteId, entryRevision: entry.revision });
    })();
    return this.getDelivery(profileId, id);
  }
}
