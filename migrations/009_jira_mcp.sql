-- Jira worklogs are now posted by the user's agent through a Jira MCP server.
-- Daydiff no longer verifies a Jira account, so the stored account metadata is dropped.
DROP TABLE IF EXISTS jira_accounts;
