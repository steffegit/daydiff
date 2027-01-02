-- Where the person moved work by hand: one row per activity, the folder or repository it came from
-- and the project it went to. Enough matching rows make Daydiff suggest a rule.
CREATE TABLE work_corrections (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  activity_id TEXT NOT NULL,
  workspace TEXT NOT NULL,
  label TEXT NOT NULL,
  project_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, activity_id)
);

-- Rules the person accepted: new work from the folder goes to the project.
CREATE TABLE work_rules (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  workspace TEXT NOT NULL,
  label TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (profile_id, workspace)
);
