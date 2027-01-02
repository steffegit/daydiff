import type {
  JiraDelivery, JiraDeliveryState, JiraReadyWorklogs, JiraValidationIssue, JiraWorklogPayload, Profile, Selection,
} from '../contracts.js';
import { SCHEMA_VERSION } from '../contracts.js';
import type { Repository } from '../index/repository.js';
import { buildWorklogDrafts, selectionActivities } from '../reports/service.js';
import { digest, stableId } from '../util/id.js';

/**
 * Local journal for Jira worklogs.
 *
 * Daydiff never talks to Jira. It prepares worklog drafts from confirmed time, a human approves
 * them, and the user's agent posts the approved ones with its own Jira MCP server and then calls
 * markLogged. The journal is what keeps a worklog from being posted twice or posted stale.
 */

export class JiraWorkflowError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export interface JiraServiceOptions {
  repo: Repository;
}

const DESTINATION = 'jira-mcp';
const OPEN_STATES: JiraDeliveryState[] = ['DRAFT', 'APPROVED'];
const LEGACY_IN_FLIGHT: JiraDeliveryState[] = ['SENDING', 'UNKNOWN'];

interface DeliveryRow {
  id: string; profile_id: string; issue_key: string; time_entry_id: string; activity_id: string;
  entry_revision: number; work_date: string; started_at: string | null; duration_seconds: number;
  description: string; payload: string; state: JiraDeliveryState; approval_time: string | null;
  approved_by: string | null; remote_id: string | null; submitted_at: string | null;
  last_error_code: string | null; last_error: string | null; created_at: string; updated_at: string;
}

/** Jira's own duration notation, e.g. "1h 30m". */
export function jiraDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours}h` : '', rest ? `${rest}m` : ''].filter(Boolean).join(' ');
}

function payloadFor(issueKey: string, started: string, seconds: number, comment: string): JiraWorklogPayload {
  return { issueKey, started, timeSpentSeconds: seconds, timeSpent: jiraDuration(seconds), comment };
}

/** Older rows stored the Jira REST body (ADF comment); present them in the current shape. */
function parsePayload(raw: string, row: DeliveryRow): JiraWorklogPayload {
  const value = JSON.parse(raw) as Partial<JiraWorklogPayload> & { comment?: unknown };
  const comment = typeof value.comment === 'string' ? value.comment : row.description;
  return payloadFor(value.issueKey ?? row.issue_key, value.started ?? row.started_at ?? '', value.timeSpentSeconds ?? row.duration_seconds, comment);
}

function mapDelivery(row: DeliveryRow): JiraDelivery {
  return {
    id: row.id, profileId: row.profile_id, issueKey: row.issue_key, timeEntryId: row.time_entry_id,
    activityId: row.activity_id, entryRevision: row.entry_revision, workDate: row.work_date, startedAt: row.started_at,
    durationSeconds: row.duration_seconds, description: row.description, payload: parsePayload(row.payload, row),
    state: row.state, approvalTime: row.approval_time, approvedBy: row.approved_by, remoteId: row.remote_id,
    loggedAt: row.state === 'SUBMITTED' ? row.submitted_at : null, lastErrorCode: row.last_error_code,
    lastError: row.last_error, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function sameInstant(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left || !right) return false;
  const a = new Date(left).getTime();
  const b = new Date(right).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1000;
}

export class JiraService {
  readonly repo: Repository;

  constructor(options: JiraServiceOptions) {
    this.repo = options.repo;
  }

  private event(deliveryId: string, profileId: string, event: string, detail?: unknown): void {
    this.repo.db.prepare('INSERT INTO jira_delivery_events(id,profile_id,delivery_id,timestamp,event,detail) VALUES (?,?,?,?,?,?)').run(
      stableId('jiraevt', deliveryId, event, this.repo.clock(), String(Math.random())), profileId, deliveryId,
      this.repo.clock(), event, detail === undefined ? null : JSON.stringify(detail),
    );
  }

  private getDeliveryRow(profileId: string, deliveryId: string): DeliveryRow {
    const row = this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE id=?').get(deliveryId) as DeliveryRow | undefined;
    if (!row) throw new JiraWorkflowError('DELIVERY_NOT_FOUND', `Jira worklog draft not found: ${deliveryId}`);
    if (row.profile_id !== profileId) throw new JiraWorkflowError('E_CROSS_PROFILE', 'Cross-profile Jira worklog access rejected');
    return row;
  }

  getDelivery(profileId: string, deliveryId: string): JiraDelivery {
    return mapDelivery(this.getDeliveryRow(profileId, deliveryId));
  }

  listDeliveries(profileId: string, state?: JiraDeliveryState): JiraDelivery[] {
    this.repo.requireProfile(profileId);
    const rows = state
      ? this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE profile_id=? AND state=? ORDER BY work_date,started_at,created_at,id').all(profileId, state) as DeliveryRow[]
      : this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE profile_id=? ORDER BY work_date,started_at,created_at,id').all(profileId) as DeliveryRow[];
    return rows.map(mapDelivery);
  }

  listEvents(profileId: string, deliveryId: string): Array<{ timestamp: string; event: string; detail: unknown }> {
    this.getDeliveryRow(profileId, deliveryId);
    const rows = this.repo.db.prepare('SELECT timestamp,event,detail FROM jira_delivery_events WHERE profile_id=? AND delivery_id=? ORDER BY rowid').all(profileId, deliveryId) as Array<{ timestamp: string; event: string; detail: string | null }>;
    return rows.map((row) => ({ timestamp: row.timestamp, event: row.event, detail: row.detail ? JSON.parse(row.detail) as unknown : null }));
  }

  /** Create or refresh DRAFT worklogs from a reviewed selection. Nothing leaves the device. */
  createProposals(profileId: string, selectionId: string, locale?: 'en' | 'ro'): { deliveries: JiraDelivery[]; warnings: string[] } {
    const profile = this.repo.requireProfile(profileId);
    const selection: Selection = this.repo.requireSelection(selectionId, profileId);
    const activities = selectionActivities(this.repo, profile, selection);
    const built = buildWorklogDrafts(this.repo, profile, activities, locale ?? profile.locale);
    const warnings = [...built.warnings];
    const created: JiraDelivery[] = [];
    this.repo.db.transaction(() => {
      for (const draft of built.drafts) {
        const entry = this.repo.requireTimeEntry(draft.timeEntryId);
        const activity = this.repo.requireActivity(draft.activityId);
        if (entry.activityId !== activity.id) throw new JiraWorkflowError('INVALID_DRAFT', 'Worklog draft does not match its time entry activity.');
        const logged = this.repo.db.prepare("SELECT * FROM jira_deliveries WHERE profile_id=? AND time_entry_id=? AND state IN ('SUBMITTED','SENDING','UNKNOWN') ORDER BY updated_at DESC LIMIT 1").get(profileId, entry.id) as DeliveryRow | undefined;
        if (logged) {
          if (logged.entry_revision !== entry.revision) warnings.push(`${draft.issueKey} on ${entry.workDate} changed after it was logged to Jira. Update that worklog in Jira directly.`);
          created.push(mapDelivery(logged));
          continue;
        }
        const deliveryKey = stableId('jirakey', profileId, DESTINATION, draft.issueKey, entry.id, String(entry.revision));
        const existing = this.repo.db.prepare('SELECT * FROM jira_deliveries WHERE delivery_key=?').get(deliveryKey) as DeliveryRow | undefined;
        if (existing) { created.push(mapDelivery(existing)); continue; }
        const now = this.repo.clock();
        const id = stableId('jira', deliveryKey);
        const stale = this.repo.db.prepare("SELECT id FROM jira_deliveries WHERE profile_id=? AND time_entry_id=? AND state IN ('DRAFT','APPROVED') AND delivery_key<>?").all(profileId, entry.id, deliveryKey) as Array<{ id: string }>;
        for (const old of stale) {
          this.repo.db.prepare("UPDATE jira_deliveries SET state='SUPERSEDED',updated_at=? WHERE id=?").run(now, old.id);
          this.event(old.id, profileId, 'SUPERSEDED', { reason: 'newer entry revision', replacementId: id });
        }
        const payload = payloadFor(draft.issueKey, draft.started ?? entry.startAt ?? '', draft.durationSeconds, draft.description);
        this.repo.db.prepare(`INSERT INTO jira_deliveries(id,profile_id,delivery_key,destination,account_id,issue_key,time_entry_id,activity_id,entry_revision,work_date,started_at,duration_seconds,description,payload_digest,payload,operation,parent_delivery_id,state,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          id, profileId, deliveryKey, DESTINATION, '', draft.issueKey, entry.id, activity.id,
          entry.revision, entry.workDate, draft.started, draft.durationSeconds, draft.description, digest(JSON.stringify(payload)),
          JSON.stringify(payload), 'CREATE', null, 'DRAFT', now, now,
        );
        this.event(id, profileId, 'DRAFT_CREATED', { issueKey: draft.issueKey, timeEntryId: entry.id, entryRevision: entry.revision });
        created.push(this.getDelivery(profileId, id));
      }
    })();
    return { deliveries: created, warnings };
  }

  /**
   * The day's worklogs for the app's "Log to Jira" dialog: drafts are created or refreshed from the
   * reviewed selection, and each one comes with what still blocks it.
   */
  dayWorklogs(profileId: string, selectionId: string, locale?: 'en' | 'ro'): { deliveries: Array<JiraDelivery & { issues: JiraValidationIssue[] }>; warnings: string[] } {
    const { deliveries, warnings } = this.createProposals(profileId, selectionId, locale);
    const unique = [...new Map(deliveries.map((delivery) => [delivery.id, delivery])).values()];
    return {
      deliveries: unique.map((delivery) => ({
        ...delivery,
        issues: delivery.state === 'DRAFT' || delivery.state === 'APPROVED' ? this.validate(profileId, delivery.id) : [],
      })),
      warnings,
    };
  }

  /** Checks that the reviewed data behind a worklog still matches what would be posted. */
  validate(profileId: string, deliveryId: string): JiraValidationIssue[] {
    const profile: Profile = this.repo.requireProfile(profileId);
    const delivery = this.getDelivery(profileId, deliveryId);
    const issues: JiraValidationIssue[] = [];
    if (delivery.durationSeconds <= 0) issues.push({ code: 'NO_CONFIRMED_TIME', message: 'Only positive confirmed time can be logged.' });
    if (!delivery.startedAt || !delivery.payload.started) issues.push({ code: 'MISSING_START', message: 'Set a start time on the activity first; Daydiff never invents one.' });
    else if (Number.isNaN(new Date(delivery.payload.started).getTime())) issues.push({ code: 'INVALID_START', message: 'The start time is invalid.' });
    let entry; let activity;
    try { entry = this.repo.requireTimeEntry(delivery.timeEntryId); }
    catch { issues.push({ code: 'ENTRY_MISSING', message: 'The time entry no longer exists.' }); return issues; }
    try { activity = this.repo.requireActivity(delivery.activityId); }
    catch { issues.push({ code: 'ACTIVITY_MISSING', message: 'The activity no longer exists.' }); return issues; }
    if (activity.profileId !== profile.id || entry.activityId !== activity.id) issues.push({ code: 'CROSS_PROFILE', message: 'This worklog references data outside the profile.' });
    if (entry.revision !== delivery.entryRevision) issues.push({ code: 'ENTRY_CHANGED', message: 'The time entry changed after this draft was made. Prepare drafts again.' });
    if (entry.confirmedSeconds !== delivery.durationSeconds) issues.push({ code: 'DURATION_CHANGED', message: 'Confirmed time no longer matches this draft.' });
    if (activity.issue !== delivery.issueKey) issues.push({ code: 'ISSUE_CHANGED', message: 'The activity issue key no longer matches this draft.' });
    if (activity.excluded || activity.private) issues.push({ code: 'ACTIVITY_EXCLUDED', message: 'Private or excluded activities are never logged.' });
    if (!sameInstant(entry.startAt, delivery.startedAt)) issues.push({ code: 'START_CHANGED', message: 'The start time no longer matches this draft.' });
    if (entry.overlapState === 'UNRESOLVED') issues.push({ code: 'OVERLAP_UNRESOLVED', message: 'Resolve the overlapping time first.' });
    return [...new Map(issues.map((issue) => [`${issue.code}:${issue.message}`, issue])).values()];
  }

  /** Human approval. Never exposed over MCP. */
  approveDelivery(profileId: string, deliveryId: string, approver = 'local-user'): JiraDelivery {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (delivery.state !== 'DRAFT') throw new JiraWorkflowError('INVALID_STATE', `Only drafts can be approved (this one is ${delivery.state}).`);
    const issues = this.validate(profileId, deliveryId);
    if (issues.length > 0) {
      const message = issues.map((issue) => issue.message).join(' ');
      this.repo.db.prepare('UPDATE jira_deliveries SET last_error_code=?,last_error=?,updated_at=? WHERE id=?').run(issues[0]!.code, message, this.repo.clock(), deliveryId);
      this.event(deliveryId, profileId, 'APPROVAL_BLOCKED', { issues });
      throw new JiraWorkflowError('DRAFT_NOT_READY', message);
    }
    const now = this.repo.clock();
    this.repo.db.transaction(() => {
      const result = this.repo.db.prepare("UPDATE jira_deliveries SET state='APPROVED',approval_time=?,approved_by=?,last_error_code=NULL,last_error=NULL,updated_at=? WHERE id=? AND profile_id=? AND state='DRAFT'").run(now, approver, now, deliveryId, profileId);
      if (result.changes !== 1) throw new JiraWorkflowError('INVALID_STATE', 'The draft changed before it could be approved.');
      this.event(deliveryId, profileId, 'APPROVED', { approvedBy: approver, worklog: delivery.payload });
    })();
    return this.getDelivery(profileId, deliveryId);
  }

  /** Approved worklogs the agent may post now, and approved ones that went stale since approval. */
  readyWorklogs(profileId: string): JiraReadyWorklogs {
    const ready: JiraReadyWorklogs['ready'] = [];
    const blocked: JiraReadyWorklogs['blocked'] = [];
    for (const delivery of this.listDeliveries(profileId, 'APPROVED')) {
      const issues = this.validate(profileId, delivery.id);
      if (issues.length > 0) blocked.push({ deliveryId: delivery.id, issueKey: delivery.issueKey, issues });
      else ready.push({ deliveryId: delivery.id, workDate: delivery.workDate, worklog: delivery.payload });
    }
    return { schemaVersion: SCHEMA_VERSION, profileId, ready, blocked };
  }

  /** Record that the worklog now exists in Jira (reported by the agent, or by the user). */
  markLogged(profileId: string, deliveryId: string, options: { jiraWorklogId?: string | null; reportedBy?: string } = {}): { delivery: JiraDelivery; alreadyLogged: boolean } {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (delivery.state === 'SUBMITTED') return { delivery, alreadyLogged: true };
    if (delivery.state !== 'APPROVED' && !LEGACY_IN_FLIGHT.includes(delivery.state)) {
      throw new JiraWorkflowError('APPROVAL_REQUIRED', `Only approved worklogs can be marked as logged (this one is ${delivery.state}).`);
    }
    if (delivery.state === 'APPROVED') {
      const issues = this.validate(profileId, deliveryId);
      if (issues.length > 0) throw new JiraWorkflowError('DRAFT_NOT_READY', issues.map((issue) => issue.message).join(' '));
    }
    const now = this.repo.clock();
    const remoteId = options.jiraWorklogId?.trim() || null;
    this.repo.db.transaction(() => {
      this.repo.db.prepare("UPDATE jira_deliveries SET state='SUBMITTED',remote_id=COALESCE(?,remote_id),remote_seconds=duration_seconds,submitted_at=?,reconciled_at=?,last_error_code=NULL,last_error=NULL,updated_at=? WHERE id=? AND profile_id=?").run(remoteId, now, now, now, deliveryId, profileId);
      this.event(deliveryId, profileId, 'LOGGED', { jiraWorklogId: remoteId, reportedBy: options.reportedBy ?? 'agent' });
    })();
    return { delivery: this.getDelivery(profileId, deliveryId), alreadyLogged: false };
  }

  discardDelivery(profileId: string, deliveryId: string): JiraDelivery {
    const delivery = this.getDelivery(profileId, deliveryId);
    if (delivery.state === 'REJECTED') return delivery;
    if (!OPEN_STATES.includes(delivery.state) && delivery.state !== 'FAILED') {
      throw new JiraWorkflowError('INVALID_STATE', `A ${delivery.state} worklog cannot be discarded.`);
    }
    const now = this.repo.clock();
    this.repo.db.transaction(() => {
      this.repo.db.prepare("UPDATE jira_deliveries SET state='REJECTED',updated_at=? WHERE id=? AND profile_id=?").run(now, deliveryId, profileId);
      this.event(deliveryId, profileId, 'DISCARDED', { previousState: delivery.state });
    })();
    return this.getDelivery(profileId, deliveryId);
  }
}
