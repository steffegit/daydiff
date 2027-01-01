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
  updatedAt: string;
}

export interface GlobalSettingsPatch {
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
  | 'claude-code'
  | 'codex'
  | 'opencode'
  | 'github-copilot'
  | 'pi'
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
  | 'pi';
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
export type Audience = 'daily' | 'weekly' | 'handover' | 'client' | 'worklog' | 'allocation';
export type OutputFormat = 'markdown' | 'json' | 'csv';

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

export type JiraDeliveryState =
  | 'DRAFT' | 'APPROVED' | 'SENDING' | 'SUBMITTED' | 'UNKNOWN' | 'FAILED' | 'REJECTED' | 'SUPERSEDED';

export interface JiraAccount {
  profileId: string;
  siteUrl: string;
  accountId: string;
  displayName: string;
  email: string | null;
  timeZone: string | null;
  serverVersion: string | null;
  timeTrackingEnabled: boolean;
  permissions: Record<string, boolean>;
  verifiedAt: string;
}

export interface JiraDeliveryPayload {
  issueKey: string;
  started: string;
  timeSpentSeconds: number;
  comment: {
    type: 'doc';
    version: 1;
    content: Array<{ type: 'paragraph'; content: Array<{ type: 'text'; text: string }> }>;
  };
  adjustEstimate: 'leave';
}

export interface JiraDelivery {
  id: string;
  profileId: string;
  deliveryKey: string;
  destination: string;
  accountId: string;
  issueKey: string;
  timeEntryId: string;
  activityId: string;
  entryRevision: number;
  workDate: string;
  startedAt: string | null;
  durationSeconds: number;
  description: string;
  payloadDigest: string;
  payload: JiraDeliveryPayload;
  operation: 'CREATE' | 'UPDATE';
  parentDeliveryId: string | null;
  state: JiraDeliveryState;
  approvalTime: string | null;
  approvedBy: string | null;
  attempts: number;
  remoteId: string | null;
  remoteSeconds: number | null;
  lastErrorCode: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  reconciledAt: string | null;
}

export interface JiraValidationIssue {
  code: string;
  message: string;
}

export interface JiraPreflight {
  deliveryId: string;
  eligible: boolean;
  issues: JiraValidationIssue[];
  warnings: string[];
  remoteMatches: Array<{ id: string; issueKey: string; started: string; timeSpentSeconds: number; authorAccountId: string | null }>;
  issue?: { key: string; summary: string; projectKey: string; projectName: string; remainingEstimateSeconds: number | null; timeSpentSeconds: number | null };
  destination?: string;
  payload?: JiraDeliveryPayload;
}

export interface JiraConnectionStatus {
  schemaVersion: typeof SCHEMA_VERSION;
  profileId: string;
  environmentConfigured: boolean;
  baseUrl: string | null;
  account: JiraAccount | null;
  verified: boolean;
  issues: JiraValidationIssue[];
  warnings: string[];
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
