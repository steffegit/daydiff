-- Work context: company employee / outsourcing / personal, clients, projects and roles.
-- Existing profiles and activities remain valid with safe defaults.

ALTER TABLE profiles ADD COLUMN work_mode TEXT NOT NULL DEFAULT 'company_employee' CHECK(work_mode IN ('company_employee', 'outsourcing', 'personal'));
ALTER TABLE profiles ADD COLUMN active_client_id TEXT;
ALTER TABLE profiles ADD COLUMN active_project_id TEXT;

UPDATE profiles
SET work_mode = CASE kind
  WHEN 'client' THEN 'outsourcing'
  WHEN 'personal' THEN 'personal'
  ELSE 'company_employee'
END;

CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  color TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX clients_profile ON clients(profile_id, name);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  code TEXT,
  color TEXT,
  role TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX projects_profile ON projects(profile_id, name);
CREATE INDEX projects_profile_client ON projects(profile_id, client_id);

ALTER TABLE activities ADD COLUMN client_id TEXT REFERENCES clients(id) ON DELETE SET NULL;
ALTER TABLE activities ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE activities ADD COLUMN role TEXT;

ALTER TABLE evidence ADD COLUMN client TEXT;

CREATE INDEX activities_profile_client ON activities(profile_id, client_id);
CREATE INDEX activities_profile_project ON activities(profile_id, project_id);
