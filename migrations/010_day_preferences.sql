-- App preferences that shape the day view (usual day length, optional finance, shortcuts, suggestions).
ALTER TABLE global_settings ADD COLUMN preferences TEXT NOT NULL DEFAULT '{}';

-- "Needs you" items the user chose to skip. Keyed by the item's stable id so it stays skipped.
CREATE TABLE need_dismissals (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  need_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, need_id)
);
