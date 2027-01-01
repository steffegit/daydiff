# Recovery, retention and failure behavior

## Local persistence

- SQLite database: canonical per-computer DB `~/.daydiff/daydiff.sqlite` used by CLI, desktop, and MCP; demo DB `.daydiff/demo.sqlite`; override with `--db` or `DAYDIFF_DB`/`DAYDIFF_DEMO_DB`. If the canonical database does not exist and `.daydiff/daydiff.sqlite` exists in the current directory, Daydiff safely migrates a consistent copy to the canonical path and keeps the original file as a backup; on migration failure it falls back to the legacy file with a warning.
- WAL mode is enabled with a 5-second busy timeout, foreign keys on, `synchronous=NORMAL` (override with `DAYDIFF_SQLITE_SYNC=FULL`), `PRAGMA optimize` on open/close, WAL auto-checkpoint 1000 pages, 64 MB WAL journal limit, and truncate checkpoint on clean close. Migrations are ordered SQL files tracked in `schema_migrations`.
- Storage footprint and reclaim: `daydiff storage --profile ID` shows DB/WAL/SHM bytes, table/profile counts, free pages; `daydiff compact [--vacuum]` optimizes, checkpoints/truncates WAL, and optionally rewrites the DB to reclaim free pages and enable incremental auto-vacuum. See [performance-storage.md](performance-storage.md).
- Reviewed activities, evidence links, original inferred values, time entries, policies, selections, reports, local Jira drafts, deliveries, and review events persist across restarts.
- No automatic backup exists. To keep a local snapshot, copy the database while the app is stopped (including `-wal`/`-shm` if present). SQLite `.backup` is not exposed in the CLI yet.

## Failure scenarios and responses

| Scenario | Behaviour | Recovery |
|---|---|---|
| Source file/directory missing or unreadable | Source gets `lastError`; coverage marked partial; UI shows “unreadable” and warning; list coverage includes error | Restore path or use manual entry/import; never treated as zero work |
| Partially written JSONL session | Incomplete trailing line ignored with visible warning; complete records remain usable | Finish writing the session and re-import; existing evidence updates in place, no duplicate activity/evidence |
| Malformed JSONL line or invalid CSV row | Quarantined with line warning; valid rows still import | Fix row and re-import; valid rows deduplicate |
| Broken adapter / format change | Partial coverage and warnings; other sources remain usable | Manual import path remains available |
| Stale or expired selection | CLI `E_SELECTION_STALE`; HTTP 409; report refused | Reload/reselect evidence; UI creates a fresh revision-bound selection |
| Cross-profile access | Rejected (`E_CROSS_PROFILE` / HTTP 403/404) | Use the correct profile; no data returned |
| Edited activity/time/project/policy/evidence | Reports marked stale; preview shows stale banner | Regenerate preview; selection IDs re-bind on reload |
| No policy / expired policy / unknown project / conflicting rules | Allocation rows `UNCLASSIFIED`, blank approved treatment, reason shown | Import a valid dated policy or review manually; confirmed time is unchanged |
| Missing rate or currency | Estimated cost blank/unknown; currency subtotal shows known amount plus missing-rate count | Add a complete project rate/currency policy |
| Overlapping confirmed intervals | Union used for unique time; overlap seconds shown as unresolved bucket | Assign/reconcile overlap; duration-only entries flagged as uncheckable |
| Mixed allocation line seconds do not reconcile | Split rejected with exact total mismatch error | Make split seconds sum exactly to parent seconds |
| Overlapping/multiple confirmed entries for one activity | All entries remain visible; selected entry can be edited in UI | Confirm/reassign entry explicitly; no automatic double-count fix |
| Offline / model unavailable | No model is used; deterministic templates still work | No recovery needed |
| Network unavailable | Release A has no network dependency | No recovery needed |

## Recovery commands

```bash
# Rebuild the local index from enabled consented sources (discards manual edits/manual activities)
npx tsx src/cli/main.ts rebuild --profile work --db <db>

# Delete indexed evidence before an instant and mark outputs stale
npx tsx src/cli/main.ts delete-before --profile work --before 2026-01-01T00:00:00Z --db <db>

# Delete one evidence item and dependent derived excerpts
npx tsx src/cli/main.ts delete-evidence --profile work --id ev_... --db <db>

# Undo the latest activity or time-entry edit (audit-backed; one step at a time)
npx tsx src/cli/main.ts undo --profile work --db <db>

# Purge the profile's indexed local data (requires explicit confirmation)
npx tsx src/cli/main.ts purge --profile work --confirm --db <db>
```

`undo` restores the previous activity or time-entry row snapshot and marks the review event undone. It does not undo merges, splits, evidence deletion, policy import, purge, or report generation. Original source files are never removed by any Daydiff command.

## Jira delivery recovery (Release B)

| Situation | State | Recovery |
|---|---|---|
| Preflight blocked (auth/permission/issue/duplicate) | stays `DRAFT` or `APPROVED` with error | Fix env/access or duplicate; rerun preflight/approval. Nothing was sent |
| Rate limit / validation / 4xx rejection | `FAILED` with code/retry-after in events | `daydiff jira reopen --id`, then fresh human approval; no automatic retry |
| Timeout / network / 5xx after send | `UNKNOWN` | `daydiff jira reconcile --id` (read-only GET). Match → `SUBMITTED` with remote ID; no match → `FAILED` (`NO_REMOTE_MATCH`), then reopen + fresh approval |
| Likely existing remote match | `REMOTE_MATCH` on `DRAFT`/`APPROVED` | Local `jira reconcile --link-existing` or UI “Link existing remote worklog” after review; no POST |
| Submitted entry edited | `SUBMITTED` parent | `jira correction --id` / UI Prepare correction → DRAFT UPDATE → preflight → human approval → PUT; parent becomes `SUPERSEDED` |
| Offline before send | preflight blocked `NETWORK`, stays `APPROVED` | Restore connectivity and submit again; no claim/POST occurred |
| Credentials missing after restart | drafts/journal intact, remote calls blocked `JIRA_NOT_CONFIGURED` | Re-export env credentials; tokens are intentionally not stored |

No background retry or batch replay exists. Delivery events are append-only in `jira_delivery_events`; `jira deliveries` and the UI journal show state, attempts, remote ID, payload digest, and last error.

## What remains after deletion/purge

- Original source files remain wherever they are stored.
- Files already exported or downloaded remain plain local files; Daydiff cannot recall them.
- Release B Jira deliveries may exist remotely if a human explicitly approved and submitted them. Purging the local profile deletes local `jira_deliveries`/events and cannot delete remote Jira worklogs; remove or correct them in Jira separately. Before purge, export remote IDs from the delivery journal if needed.
- No search index or cached preview other than SQLite reports exists; deleting evidence marks reports stale and clears stored evidence excerpt/metadata.

## Known recovery gaps

- No automatic scheduled backups, restore command, or database integrity check CLI.
- No automatic retention schedule; retention is user-triggered.
- No encrypted database or encrypted export.
- Corrupted SQLite files require restoring from a user-made copy or starting a fresh profile; no in-app repair tool.
