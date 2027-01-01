CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('work', 'client', 'personal')),
  locale TEXT NOT NULL,
  timezone TEXT NOT NULL,
  working_days TEXT NOT NULL,
  holidays TEXT NOT NULL,
  authorized_roots TEXT NOT NULL,
  exclusions TEXT NOT NULL,
  client_boundary TEXT,
  checkpoint TEXT,
  join_minutes INTEGER NOT NULL DEFAULT 10,
  no_diacritics INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  locator TEXT NOT NULL,
  parser_version TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  hidden INTEGER NOT NULL DEFAULT 0,
  import_cursor TEXT,
  coverage TEXT NOT NULL DEFAULT '{}',
  last_error TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(profile_id, type, locator)
);

CREATE TABLE evidence (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  native_id TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  end_timestamp TEXT,
  actor TEXT,
  locator TEXT NOT NULL,
  digest TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  evidence_type TEXT NOT NULL,
  title TEXT NOT NULL,
  project TEXT,
  issue TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(profile_id, source_id, native_id)
);
CREATE INDEX evidence_profile_time ON evidence(profile_id, timestamp);

CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  original_title TEXT NOT NULL,
  title_ro TEXT,
  status TEXT NOT NULL,
  original_status TEXT NOT NULL,
  project TEXT,
  client TEXT,
  issue TEXT,
  confidence_reason TEXT NOT NULL,
  private INTEGER NOT NULL DEFAULT 0,
  context TEXT,
  context_ro TEXT,
  blocker TEXT,
  blocker_ro TEXT,
  excluded INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX activities_profile ON activities(profile_id, excluded);

CREATE TABLE activity_evidence (
  activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  evidence_id TEXT NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  part_id TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(activity_id, evidence_id, part_id)
);

CREATE TABLE time_entries (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  start_at TEXT,
  end_at TEXT,
  proposed_seconds INTEGER,
  confirmed_seconds INTEGER,
  origin TEXT NOT NULL,
  overlap_state TEXT NOT NULL DEFAULT 'NONE',
  billability TEXT NOT NULL DEFAULT 'UNDECIDED',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX time_activity ON time_entries(activity_id);

CREATE TABLE policies (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  document TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(profile_id, version)
);

CREATE TABLE allocations (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  time_entry_id TEXT NOT NULL REFERENCES time_entries(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES allocations(id) ON DELETE CASCADE,
  entity TEXT,
  project TEXT,
  cost_center TEXT,
  work_type TEXT,
  phase TEXT,
  seconds INTEGER NOT NULL,
  billability TEXT NOT NULL,
  budget_category TEXT,
  policy_version TEXT,
  suggestion TEXT NOT NULL,
  review_state TEXT NOT NULL,
  rationale TEXT NOT NULL,
  approved_treatment TEXT,
  currency TEXT,
  estimated_cost TEXT,
  evidence_refs TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX allocations_profile ON allocations(profile_id, time_entry_id);

CREATE TABLE selections (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  evidence_ids TEXT NOT NULL,
  evidence_parts TEXT NOT NULL DEFAULT '{}',
  activity_revisions TEXT NOT NULL,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  selection_id TEXT REFERENCES selections(id) ON DELETE SET NULL,
  audience TEXT NOT NULL,
  locale TEXT NOT NULL,
  format TEXT NOT NULL,
  activity_revisions TEXT NOT NULL,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  template_version TEXT NOT NULL,
  finalized_at TEXT,
  content TEXT NOT NULL,
  stale INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE deliveries (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  destination TEXT NOT NULL,
  account TEXT,
  issue TEXT,
  entry_revision INTEGER NOT NULL,
  payload_digest TEXT NOT NULL,
  approval_time TEXT,
  state TEXT NOT NULL,
  remote_id TEXT,
  error TEXT,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(destination, account, issue, entry_revision)
);

CREATE TABLE review_events (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  changed_field TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  reason TEXT,
  revision INTEGER NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX review_profile ON review_events(profile_id, timestamp);
