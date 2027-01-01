-- Per-profile provider preferences and persisted review exclusions.
CREATE TABLE provider_preferences (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  consented INTEGER NOT NULL DEFAULT 0,
  locator TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(profile_id, provider_id)
);

CREATE TABLE review_exclusions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider_id TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('project', 'client', 'thread', 'evidence')),
  value TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(profile_id, kind, value)
);
CREATE INDEX review_exclusions_profile ON review_exclusions(profile_id, kind);
