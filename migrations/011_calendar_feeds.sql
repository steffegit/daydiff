-- Calendar addresses (secret iCal URLs) that Daydiff downloads to a local file and reads as a calendar-ics source.
CREATE TABLE calendar_feeds (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  cache_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  fetched_at TEXT,
  last_error TEXT,
  UNIQUE (profile_id, url)
);
