CREATE TABLE issue_catalog (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  project TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY(profile_id, key)
);
