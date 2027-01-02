-- Proposals from the person's own agent CLI. They only show as "Needs you" items and change
-- nothing until the person accepts one. A newer run for the same activity replaces the old one.
CREATE TABLE ai_suggestions (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  activity_id TEXT NOT NULL,
  issue TEXT,
  title TEXT,
  reason TEXT,
  agent TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, activity_id)
);
