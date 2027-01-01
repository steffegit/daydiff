-- Query-planner and sort-path indexes for the review/ledger workload.
CREATE INDEX IF NOT EXISTS evidence_profile_live_time ON evidence(profile_id, deleted, timestamp, id);
CREATE INDEX IF NOT EXISTS activities_profile_created ON activities(profile_id, created_at, id);
CREATE INDEX IF NOT EXISTS reports_profile_audience ON reports(profile_id, audience);
CREATE INDEX IF NOT EXISTS review_profile_undone_time ON review_events(profile_id, undone, timestamp);
CREATE INDEX IF NOT EXISTS time_entries_work_date ON time_entries(work_date, activity_id);
CREATE INDEX IF NOT EXISTS jira_deliveries_profile_created ON jira_deliveries(profile_id, created_at, id);
CREATE INDEX IF NOT EXISTS evidence_source_id ON evidence(source_id);
CREATE INDEX IF NOT EXISTS activity_evidence_evidence_activity ON activity_evidence(evidence_id, activity_id);
