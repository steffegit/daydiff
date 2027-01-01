CREATE TABLE jira_accounts (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  site_url TEXT NOT NULL,
  account_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email TEXT,
  time_zone TEXT,
  server_version TEXT,
  time_tracking_enabled INTEGER NOT NULL,
  permissions TEXT NOT NULL,
  verified_at TEXT NOT NULL
);

CREATE TABLE jira_deliveries (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  delivery_key TEXT NOT NULL UNIQUE,
  destination TEXT NOT NULL,
  account_id TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  time_entry_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  entry_revision INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  started_at TEXT,
  duration_seconds INTEGER NOT NULL,
  description TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  payload TEXT NOT NULL,
  operation TEXT NOT NULL DEFAULT 'CREATE' CHECK(operation IN ('CREATE', 'UPDATE')),
  parent_delivery_id TEXT REFERENCES jira_deliveries(id) ON DELETE SET NULL,
  state TEXT NOT NULL CHECK(state IN ('DRAFT', 'APPROVED', 'SENDING', 'SUBMITTED', 'UNKNOWN', 'FAILED', 'REJECTED', 'SUPERSEDED')),
  approval_time TEXT,
  approved_by TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  remote_id TEXT,
  remote_seconds INTEGER,
  last_error_code TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  submitted_at TEXT,
  reconciled_at TEXT
);
CREATE INDEX jira_deliveries_profile ON jira_deliveries(profile_id, state);
CREATE INDEX jira_deliveries_issue ON jira_deliveries(profile_id, issue_key);

CREATE TABLE jira_delivery_events (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL REFERENCES jira_deliveries(id) ON DELETE CASCADE,
  timestamp TEXT NOT NULL,
  event TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX jira_events_delivery ON jira_delivery_events(delivery_id, timestamp);
