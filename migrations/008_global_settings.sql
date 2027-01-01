-- App-wide, non-secret defaults. Profile data remains isolated in the existing tables.
CREATE TABLE global_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  locale TEXT NOT NULL,
  theme TEXT NOT NULL,
  timezone TEXT,
  retention TEXT NOT NULL DEFAULT '{}',
  provider_defaults TEXT NOT NULL DEFAULT '{}',
  client_defaults TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
