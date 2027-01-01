CREATE INDEX IF NOT EXISTS evidence_native_lookup ON evidence(profile_id, native_id);
CREATE INDEX IF NOT EXISTS activity_evidence_evidence ON activity_evidence(evidence_id);
CREATE INDEX IF NOT EXISTS selections_profile ON selections(profile_id, expires_at);
CREATE INDEX IF NOT EXISTS reports_profile ON reports(profile_id, created_at);
