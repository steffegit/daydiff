export const SCHEMA_VERSION = '1.0.0' as const;
export const TEMPLATE_VERSION = 'A1' as const;

export type Locale = 'en' | 'ro';
export type ThemePreference = 'dark' | 'light' | 'system';
export type ProfileKind = 'work' | 'client' | 'personal';

export interface RetentionPreferences {
  /** Preferred UTC cutoff shown in Settings; null means no preference saved yet. */
  cutoff: string | null;
}

export interface GlobalSettings {
  schemaVersion: typeof SCHEMA_VERSION;
  locale: Locale;
  theme: ThemePreference;
  timezone: string | null;
  retention: RetentionPreferences;
  /** Non-secret provider defaults (IDs, modes, preferences). Never credentials. */
  providerDefaults: Record<string, unknown>;
  /** Non-secret client/project defaults. Profile evidence stays in profile tables. */
  clientDefaults: Record<string, unknown>;
  preferences: AppPreferences;
  updatedAt: string;
}

/** How the app behaves, not what it knows. All optional features start off. */
export interface AppPreferences {
  /** The user's usual working day, for the day list's bars and overtime. */
  usualDayMinutes: number;
  /** Finance allocation (policies, cost centres, the allocation output). Hidden unless turned on. */
  financeEnabled: boolean;
  /** Keyboard shortcuts such as ⌘K and ⌘\. One switch turns them all off. */
  shortcutsEnabled: boolean;
  /** Suggestions from the user's own agent CLI. Opt-in. */
  suggestionsEnabled: boolean;
  /** The person a time tracker import is for: Harvest matches the name, Toggl and Clockify the email. */
  timesheetName: string;
  timesheetEmail: string;
  /** Which agent CLI runs suggestions; '' picks the first one installed. */
  aiAgent: '' | AgentCliId;
}

export type AgentCliId = 'claude-code' | 'codex';

/** A coding agent CLI Daydiff can hand small jobs to. */
export interface AgentCliStatus {
  id: AgentCliId;
  label: string;
  installed: boolean;
  version: string | null;
  /** The name of a configured MCP server that looks like Jira, if any. */
  jiraServer: string | null;
}

export interface GlobalSettingsPatch {
  preferences?: Partial<AppPreferences>;
  locale?: Locale;
  theme?: ThemePreference;
  timezone?: string | null;
  retention?: Partial<RetentionPreferences>;
  providerDefaults?: Record<string, unknown>;
  clientDefaults?: Record<string, unknown>;
}
export type WorkMode = 'company_employee' | 'outsourcing' | 'personal';
export const WORK_ROLES = ['frontend', 'backend', 'fullstack', 'design', 'ops', 'qa', 'management', 'other'] as const;
export type WorkRole = (typeof WORK_ROLES)[number] | string;
export type SourceType =
  | 'manual'
  | 'text'
  | 'activity-csv'
  | 'calendar-csv'
  | 'calendar-ics'
  | 'forge'
  | 'claude-code'
  | 'codex'
  | 'opencode'
  | 'github-copilot'
  | 'pi'
  | 'cursor'
  | 'gemini-cli'
  | 'aider'
  | 'zed'
  | 'git';
export type ProviderId =
  | 'claude-code'
  | 'codex'
  | 't3-code'
  | 'opencode'
  | 'cursor'
  | 'muse'
  | 'github-copilot'
  | 'kiro'
  | 'antigravity'
  | 'grok'
  | 'pi'
  | 'gemini-cli'
  | 'aider'
  | 'zed'
  | 'windsurf';
export type ProviderIconKey = ProviderId;
export type ProviderReaderStatus = 'local-adapter' | 'detection-only';
export type ReviewExclusionKind = 'project' | 'client' | 'thread' | 'evidence';

export interface ProviderPreference {
  profileId: string;
  providerId: ProviderId;
  enabled: boolean;
  consented: boolean;
  locator: string | null;
  updatedAt: string;
}

export interface ReviewExclusion {
  id: string;
  profileId: string;
  providerId: ProviderId | null;
  kind: ReviewExclusionKind;
  value: string;
  createdAt: string;
}

export interface ProviderReaderInfo {
  status: ProviderReaderStatus;
  sourceType: SourceType | null;
  parserVersion: string | null;
  summary: string;
  whatWouldBeRead: string;
  manualImport: string;
}

export interface ProviderCandidate {
  id: string;
  label: string;
  path: string;
  kind: 'directory' | 'file' | 'location';
  available: boolean;
  authorized: boolean;
  /** The path with the home folder shown as ~, for display. */
  displayPath: string;
}

export interface ProviderSourceSummary {
  id: string;
  enabled: boolean;
  hidden: boolean;
  parserVersion: string;
  coverage: SourceCoverage;
  lastError: string | null;
}

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  brandIconKey: ProviderIconKey;
  description: string;
  cloudChatsAccessible: false;
  reader: ProviderReaderInfo;
  candidates: ProviderCandidate[];
  available: boolean;
  enabled: boolean;
  consented: boolean;
  locator: string | null;
  preference: ProviderPreference | null;
  sources: ProviderSourceSummary[];
}

export interface ProviderPreview {
  providerId: ProviderId;
  detectionOnly: boolean;
  available: boolean;
  summary: string;
  wouldAccess: string[];
  manualImport: string;
}

export interface ProviderCatalogResponse {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string | null;
  providers: ProviderStatus[];
}

export interface ProviderImportResult extends ImportResult {
  providerId: ProviderId;
  locator: string;
}
export type ActivityStatus =
  | 'discussed'
  | 'investigated'
  | 'drafted'
  | 'implemented'
  | 'verified'
  | 'delivered'
  | 'blocked'
  | 'unknown';
export type Billability = 'BILLABLE' | 'NONBILLABLE' | 'UNDECIDED';
export type SuggestedTreatment = 'CAPEX_CANDIDATE' | 'OPEX_CANDIDATE' | 'UNCLASSIFIED';
export type Audience = 'daily' | 'weekly' | 'handover' | 'client' | 'worklog' | 'timesheet' | 'allocation';
/** harvest, toggl and clockify are CSV files for those trackers' importers, for the timesheet only. */
export type OutputFormat = 'markdown' | 'json' | 'csv' | 'harvest' | 'toggl' | 'clockify';

export interface Profile {
  id: string;
  name: string;
  kind: ProfileKind;
  locale: Locale;
  timezone: string;
  workingDays: number[];
  holidays: string[];
  authorizedRoots: string[];
  exclusions: string[];
  clientBoundary: string | null;
  checkpoint: string | null;
  joinMinutes: number;
  noDiacritics: boolean;
  workMode: WorkMode;
  activeClientId: string | null;
  activeProjectId: string | null;
  createdAt: string;
}

export interface Client {
  id: string;
  profileId: string;
  name: string;
  code: string | null;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  profileId: string;
  clientId: string | null;
  name: string;
  code: string | null;
  color: string | null;
  role: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Source {
  id: string;
  profileId: string;
  type: SourceType;
  locator: string;
  parserVersion: string;
  enabled: boolean;
  hidden: boolean;
  importCursor: string | null;
  coverage: SourceCoverage;
  lastError: string | null;
  createdAt: string;
}

export interface SourceCoverage {
  first: string | null;
  last: string | null;
  records: number;
  warnings: string[];
  quarantined: number;
  partial: boolean;
}

export interface EvidencePart {
  id: string;
  timestamp: string;
  actor: 'human' | 'agent' | 'system' | 'unknown';
  text: string;
}

export interface Evidence {
  id: string;
  profileId: string;
  sourceId: string;
  nativeId: string;
  timestamp: string;
  endTimestamp: string | null;
  actor: string | null;
  locator: string;
  digest: string;
  excerpt: string;
  evidenceType: string;
  title: string;
  project: string | null;
  client?: string | null;
  issue: string | null;
  metadata: {
    parts?: EvidencePart[];
    minutes?: number;
    attendance?: boolean;
    manuallySuppliedIssue?: boolean;
    [key: string]: unknown;
  };
  deleted: boolean;
  createdAt: string;
}

export interface Activity {
  /** The issue's title from the issue catalog (imported or looked up by the agent), when known. */
  issueTitle?: string | null;
  id: string;
  profileId: string;
  title: string;
  originalTitle: string;
  titleRo: string | null;
  status: ActivityStatus;
  originalStatus: ActivityStatus;
  project: string | null;
  client: string | null;
  clientId?: string | null;
  projectId?: string | null;
  role?: string | null;
  issue: string | null;
  confidenceReason: string;
  private: boolean;
  context: string | null;
  contextRo: string | null;
  blocker: string | null;
  blockerRo: string | null;
  excluded: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
  evidence: Evidence[];
  timeEntries: TimeEntry[];
}

export interface TimeEntry {
  id: string;
  activityId: string;
  workDate: string;
  startAt: string | null;
  endAt: string | null;
  proposedSeconds: number | null;
  confirmedSeconds: number | null;
  origin: 'inferred' | 'imported' | 'user' | 'calendar';
  overlapState: 'NONE' | 'UNRESOLVED' | 'UNKNOWN';
  billability: Billability;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyRule {
  project: string;
  phase?: string;
  workType?: string;
  activityPattern?: string;
  costCenter?: string;
  budgetCategory?: string;
  suggestion?: Exclude<SuggestedTreatment, 'UNCLASSIFIED'>;
  exclude?: boolean;
  from?: string;
  to?: string;
  rationale: string;
}

export interface PolicyProject {
  name: string;
  entity: string;
  costCenter: string;
  budgetCategory: string;
  phase?: string;
  hourlyCostRate?: string;
  currency?: string;
}

export interface PolicyDocument {
  schemaVersion: '1.0';
  version: string;
  entity: string;
  reportingBasis: string;
  effectiveFrom: string;
  effectiveTo?: string;
  reviewer: string;
  sourceReference: string;
  projects: PolicyProject[];
  rules: PolicyRule[];
}

export interface Allocation {
  id: string;
  profileId: string;
  timeEntryId: string;
  parentId: string | null;
  entity: string | null;
  project: string | null;
  costCenter: string | null;
  workType: string | null;
  phase: string | null;
  seconds: number;
  billability: Billability;
  budgetCategory: string | null;
  policyVersion: string | null;
  suggestion: SuggestedTreatment;
  reviewState: 'PENDING_REVIEW';
  rationale: string;
  approvedTreatment: null;
  currency: string | null;
  estimatedCost: string | null;
  evidenceRefs: string[];
  workDate?: string;
  activityId?: string;
  issue?: string | null;
  description?: string;
}

export interface Selection {
  id: string;
  profileId: string;
  evidenceIds: string[];
  evidenceParts: Record<string, string[]>;
  activityRevisions: Record<string, number>;
  windowStart: string;
  windowEnd: string;
  createdAt: string;
  expiresAt: string;
}

export interface TimeSummary {
  observedSeconds: number | null;
  confirmedSeconds: number;
  uniqueSeconds: number;
  unresolvedOverlapSeconds: number;
  unallocatedSeconds: number | null;
  durationOnly: boolean;
}

export interface ReviewState {
  schemaVersion: typeof SCHEMA_VERSION;
  profile: Profile;
  window: { start: string; end: string; label: string };
  sources: Source[];
  threads: Evidence[];
  activities: Activity[];
  clients: Client[];
  projects: Project[];
  filters: { clientId: string | null; projectId: string | null };
  selection: Selection;
  coverage: SourceCoverage[];
  warnings: string[];
  missedItems: Evidence[];
  exclusions: ReviewExclusion[];
  excludedEvidenceIds: string[];
  summary: TimeSummary & {
    selectedThreads: number;
    includedActivities: number;
    unmatchedIssues: number;
    missingEvidence: number;
  };
  /** Activities that count toward the day: selected, not private, excluded or ruled out. */
  includedActivityIds: string[];
  /** Small decisions only the user can make before the day is done, each with a suggestion when one exists. */
  needs: NeedItem[];
}

export type NeedKind = 'time' | 'issue' | 'title' | 'rule' | 'overlap' | 'gap';

/**
 * One open question about the day. Suggestions come from the user's own evidence (or its calendar)
 * and are never applied without the user accepting them.
 */
export interface NeedItem {
  /** Stable for the same question, so a dismissed item stays dismissed. */
  id: string;
  kind: NeedKind;
  activityId: string | null;
  evidenceId: string | null;
  title: string;
  /** time: unconfirmed entries of the activity; overlap: the overlapping entries. */
  entryIds: string[];
  /** time: proposed seconds; overlap: overlapping seconds; gap: meeting length. */
  seconds: number | null;
  /** issue: a key found in the evidence or an overlapping calendar event. */
  issue: string | null;
  /** Where the suggestion came from; 'ai' is the person's agent CLI, accepted one at a time. */
  basis: 'proposed' | 'evidence' | 'calendar' | 'ai' | 'none';
  startAt: string | null;
  endAt: string | null;
  /** overlap: the other activity's title. */
  otherTitle: string | null;
  /** title: the clearer title the agent proposed. */
  suggestedTitle: string | null;
  /** basis 'ai': the agent's one-line reason. */
  reason: string | null;
  /** rule: work from this folder was moved to this project `count` times. */
  rule: { workspace: string; label: string; projectId: string; project: string; count: number } | null;
}

/** "Work from this folder or repository goes to this project", accepted by the person. */
export interface WorkRule {
  id: string;
  workspace: string;
  label: string;
  projectId: string;
  project: string;
  createdAt: string;
}

/** A proposal stored from the person's agent CLI, see AiAssistant. */
export interface AiSuggestion {
  activityId: string;
  issue: string | null;
  title: string | null;
  reason: string | null;
  agent: AgentCliId;
  createdAt: string;
}

/** Per-day overview used by the day list and month calendar. */
export interface DaySummary {
  date: string;
  evidenceCount: number;
  confirmedSeconds: number;
  reviewed: boolean;
  holiday: boolean;
  workingDay: boolean;
  /** Confirmed time per project, largest first, for the day list's bar. */
  projects: Array<{ name: string | null; color: string | null; seconds: number }>;
  /** The longest confirmed tasks of the day (at most five), for the day list's hover card. */
  tasks: Array<{ title: string; seconds: number }>;
  /** Open "Needs you" items on that day (skipped ones excluded). */
  needs: number;
  /** none: nothing for Jira; draft: drafts await approval; waiting: approved, not yet logged; logged: all logged. */
  jira: 'none' | 'draft' | 'waiting' | 'logged';
}

export interface DaySummaryResponse {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  /** The server clock's current date in the profile timezone (frozen in the demo). */
  today: string;
  days: DaySummary[];
}

export interface ListResponse {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  window: { start: string; end: string };
  coverage: Array<{ sourceId: string; type: SourceType; coverage: SourceCoverage; error: string | null }>;
  items: Activity[];
  warnings: string[];
  nextCursor: string | null;
  selectionId: string;
}

export interface WorklogDraft {
  destination: 'jira-local-draft';
  issueKey: string;
  workDate: string;
  started: string | null;
  durationSeconds: number;
  description: string;
  activityId: string;
  timeEntryId: string;
  entryRevision: number;
  issueVerification: 'catalog' | 'manual-unverified';
  approvalRequired: true;
}

export interface ReportResult {
  id: string;
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  audience: Audience;
  locale: Locale;
  format: OutputFormat;
  templateVersion: typeof TEMPLATE_VERSION;
  window: { start: string; end: string };
  content: string;
  stale: boolean;
  finalizedAt: string | null;
  warnings: string[];
}

/**
 * Jira worklogs are posted by the user's agent through a Jira MCP server, never by Daydiff itself.
 * Daydiff keeps the local journal: DRAFT -> APPROVED (by a human) -> SUBMITTED (the agent reported it logged).
 * SENDING, UNKNOWN and FAILED only appear on deliveries created by older versions that posted directly.
 */
export type JiraDeliveryState =
  | 'DRAFT' | 'APPROVED' | 'SUBMITTED' | 'REJECTED' | 'SUPERSEDED' | 'SENDING' | 'UNKNOWN' | 'FAILED';

/** Exactly what the agent passes to its Jira MCP server's add-worklog tool. */
export interface JiraWorklogPayload {
  issueKey: string;
  started: string;
  timeSpentSeconds: number;
  timeSpent: string;
  comment: string;
}

export interface JiraDelivery {
  id: string;
  profileId: string;
  issueKey: string;
  timeEntryId: string;
  activityId: string;
  entryRevision: number;
  workDate: string;
  startedAt: string | null;
  durationSeconds: number;
  description: string;
  payload: JiraWorklogPayload;
  state: JiraDeliveryState;
  approvalTime: string | null;
  approvedBy: string | null;
  remoteId: string | null;
  loggedAt: string | null;
  lastErrorCode: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JiraValidationIssue {
  code: string;
  message: string;
}

export interface JiraReadyWorklogs {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  ready: Array<{ deliveryId: string; workDate: string; worklog: JiraWorklogPayload }>;
  blocked: Array<{ deliveryId: string; issueKey: string; issues: JiraValidationIssue[] }>;
}

/** A local agent history Daydiff can read right away, with how busy it was lately. */
export interface DetectedProvider {
  id: ProviderId;
  label: string;
  brandIconKey: ProviderIconKey;
  /** Session files changed in the last seven days (capped; a hint, not a count of work). */
  sessionsLastWeek: number;
}

/** One agent session found on the first-run screen, read locally and not stored. */
export interface DetectedSession {
  id: string;
  /** The first thing the person asked, shortened and redacted. */
  title: string;
  startedAt: string;
  endedAt: string;
  messages: number;
  /** The folder the session ran in, when the source records one. */
  workspace: string | null;
}

export interface SetupSessionsResponse {
  providerId: ProviderId;
  sessions: DetectedSession[];
  /** Sessions found before the list was capped. */
  total: number;
}

export interface SetupDetection {
  timezone: string;
  providers: DetectedProvider[];
}

/** A calendar read from its secret iCal address. The address itself never leaves the server unmasked. */
export interface CalendarFeed {
  id: string;
  profileId: string;
  name: string;
  /** Host and the last characters of the address, e.g. calendar.google.com/…/basic.ics */
  address: string;
  createdAt: string;
  fetchedAt: string | null;
  lastError: string | null;
  sourceId: string | null;
}

/** Apple Calendar through the Mac app's EventKit helper. */
export interface AppleCalendarStatus {
  /** The helper is present and runs: the Mac app, or a local build on macOS. */
  available: boolean;
  /** What macOS allows; 'not-determined' means it will ask on connect. */
  access: 'not-determined' | 'restricted' | 'denied' | 'write-only' | 'full-access' | 'unknown';
  connected: boolean;
  sourceId: string | null;
  records: number;
  lastError: string | null;
}

/** GitHub or GitLab, read through the user's own signed-in CLI. */
export interface ForgeConnection {
  forge: 'github' | 'gitlab';
  label: string;
  command: string;
  /** The CLI is installed and signed in. */
  available: boolean;
  login: string | null;
  problem: string | null;
  connected: boolean;
  sourceId: string | null;
  records: number;
  lastError: string | null;
}

export interface QuickSetupResult {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  imported: Array<{ providerId: ProviderId; records: number; error?: string }>;
}

export interface ImportResult {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  sourceId: string;
  imported: number;
  duplicates: number;
  quarantined: number;
  warnings: string[];
  coverage: SourceCoverage;
}
