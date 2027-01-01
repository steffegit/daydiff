# SQLite performance and storage

## What the “100× boost” search found

The claim is real but **workload-dependent**, not a single universal switch:

1. **`ANALYZE` / `PRAGMA optimize` fixes bad query plans.** SQLite’s planner relies on statistics in `sqlite_stat1`/`sqlite_stat4`. Without statistics, an indexed-looking query can choose a quadratic plan. The widely shared production report describes a full-text query dropping from **5 s to 0.05 s (100×)** after `ANALYZE` ([SQLite in Production: Lessons from Four Years](https://www.developersdigest.tech/blog/sqlite-production-tips-julia-evans)). SQLite’s own docs recommend `PRAGMA optimize` on connection open/close and periodically for long-lived connections ([SQLite PRAGMA optimize](https://www.sqlite.org/pragma.html#pragma_optimize), [ANALYZE](https://www.sqlite.org/lang_analyze.html)).
2. **`WAL + synchronous=NORMAL` massively speeds up commits.** Benchmarks in the search results report roughly **34×–175×** for autocommit-heavy writes versus rollback journal + `FULL`; WAL alone gives ~5–21× on single-row commits ([SQLite WAL](https://www.sqlite.org/wal.html), [SQLite WAL mode tested](https://tabishapps.com/blog/sqlite-wal-mode-test), [WAL production notes](https://laoutaris.org/blog/sqlite-in-production)). The gain shrinks to ~10% when writes are already batched in transactions.
3. **Indexes, transactions, `temp_store=MEMORY`, cache/mmap and periodic vacuum** are supporting wins, not guaranteed 100× on their own.

### What Daydiff already had vs. what was missing

Daydiff already used WAL, `foreign_keys=ON`, `busy_timeout=5000`, batched imports in transactions, prepared statements via better-sqlite3, and most lookup indexes. It was missing:

- `synchronous=NORMAL` (was SQLite default `FULL=2`; WAL was on).
- `PRAGMA optimize` on open/close and planner statistics.
- Sort-aligned indexes for hot ledger queries (evidence live-time list, activities created list, reports latest-per-audience, review undo order, Jira journal order).
- WAL size limit, autocheckpoint tuning, temp-store memory, mmap.
- Explicit storage stats/compaction controls.
- Caps on stored agent snippet metadata.

## Changes implemented

`src/db/database.ts`:

```sql
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA auto_vacuum = INCREMENTAL;      -- new databases only, before WAL/tables
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA cache_size = -16000;            -- 16 MB page cache
PRAGMA wal_autocheckpoint = 1000;      -- ~4 MB WAL before automatic checkpoint
PRAGMA journal_size_limit = 67108864;  -- 64 MB WAL retention cap
PRAGMA mmap_size = 268435456;          -- 256 MB file-backed mmap
PRAGMA optimize(0x10002);              -- on open
```

On clean close, Daydiff runs `PRAGMA optimize` and `PRAGMA wal_checkpoint(TRUNCATE)` so the `-wal` file is checkpointed and truncated to zero. `migrations/005_performance.sql` adds indexes so the hot queries use ordered index scans without temporary B-trees:

- `evidence(profile_id, deleted, timestamp, id)`
- `activities(profile_id, created_at, id)`
- `reports(profile_id, audience)`
- `review_events(profile_id, undone, timestamp)`
- `time_entries(work_date, activity_id)`
- `jira_deliveries(profile_id, created_at, id)`
- `evidence(source_id)` and `activity_evidence(evidence_id, activity_id)`

`EXPLAIN QUERY PLAN` on the demo now shows `SEARCH ... USING INDEX evidence_profile_live_time`, `activities_profile_created`, and `reports_profile_audience` with no `USE TEMP B-TREE` for those paths.

### Measured results (not inflated to “100×”)

- On a synthetic 30,000-evidence database, 500 repeated live-evidence ordered lookups took **38.3 ms with the new covering/sort index vs 51.8 ms after dropping it (~1.35×)**. Daydiff’s queries did not exhibit the pathological 100× planner failure, so we do not claim a 100× measured speedup here. `PRAGMA optimize` is the safeguard that prevents such regressions as data grows.
- Demo seed (`165 min / 330 RON`): **~274 KB database file**, **~307 KB total** including the 32 KB `-shm` file; **0-byte WAL** after clean close.
- Synthetic **10,000** typical activity sets (evidence + 4-snippet metadata + activity + time entry + link): **27.6 MB** after checkpoint/close. That is ~2.76 KB per set; 30 GB would require roughly **10–11 million** such activity sets.
- Synthetic **2,000** sets: under **8 MB** (automated test) after checkpoint.
- Agent metadata cap: max **1,000 snippets per thread**, each redacted text capped at **4,000 characters** (~4 million characters / ~4 MB ASCII worst case per indexed thread; typical threads are far smaller). Extra snippets are omitted with a visible warning; the original source file remains unchanged and re-readable. 30 GB would require thousands of maximum-size threads or millions of normal rows — heavy use.

### Durability trade-off

`WAL + synchronous=NORMAL` keeps transactions atomic and the database corruption-safe after application crashes. On a sudden power loss or OS crash, the last few committed transactions may roll back (they are not lost silently; the DB returns to a consistent earlier commit). This is acceptable for a local review ledger that can re-import sources and re-confirm edits. Users needing fsync-per-commit durability can run with `DAYDIFF_SQLITE_SYNC=FULL` (see below) at a write-speed cost.

Environment override: `DAYDIFF_SQLITE_SYNC=FULL|NORMAL` (default `NORMAL`).

## What can grow the database

| Data | Growth behavior | Mitigation |
|---|---|---|
| Evidence rows | One per imported thread/note/CSV row/event/commit; excerpts capped at 360 chars | Delete evidence, retention cutoff, rebuild |
| Evidence `metadata.parts` | Largest field historically: full redacted snippets per agent message | Now capped at 1,000 parts × 4,000 chars per thread, with omitted-count warning |
| Activities/time entries/links | Small rows per reviewed item (~KB each with indexes) | Exclude/purge; compaction |
| Reports | One row per selection/audience/locale/format, replaced when regenerated; content scales with selected activities | Old/stale reports remain until profile purge/retention; not automatically deleted |
| Selections | Small rows, one per evidence/window/revision combination, 24h expiry | Expired rows are ignored; not automatically pruned |
| Review/Jira events | Append-only audit/delivery history, small rows | Profile purge |
| Jira deliveries | One per issue/time entry/revision/operation; payloads are small ADF comments | Discard/reject or profile purge |
| SQLite WAL | Normally auto-checkpoints around 1,000 pages (~4 MB); cap 64 MB; clean close truncates | `daydiff compact`; short transactions |
| Free pages | Deletes create reusable free pages; file may not shrink until vacuum | `daydiff compact --vacuum` or UI Vacuum |
| Original transcripts | **Not stored** — source files stay in place | Daydiff never copies full transcripts into SQLite |

Even in heavy use, normal operation stays in the megabytes-to-low-hundreds-of-megabytes range. Reaching 30 GB requires millions of normal records, thousands of maximum-size capped threads, or very large retained report content without cleanup.

## Storage tooling

CLI:

```bash
daydiff storage --profile work --db .daydiff/demo.sqlite
daydiff compact --db .daydiff/demo.sqlite                 # optimize + checkpoint/truncate WAL + incremental vacuum
daydiff compact --vacuum --db .daydiff/demo.sqlite        # rewrite DB, reclaim free pages, enable incremental auto-vacuum
```

UI: **Settings → Retention & storage** shows total/database usage with “Tidy up database” and “Reclaim disk space” actions; **Settings → Advanced & developer** shows total/database/WAL/SHM bytes, journal/sync/auto-vacuum state, page/free-page counts, per-profile counts and table row/byte sizes.

`compact` never changes application data, source files, or exports. Vacuum rewrites the local database file and can take a moment on very large files.

## Tests

`tests/storage-performance.test.ts` verifies:

- WAL, `synchronous=NORMAL`, `foreign_keys`, memory temp store, incremental auto-vacuum, bounded WAL pragmas, and clean-close WAL truncation.
- `compact --vacuum` reclaims a 2 MB deleted report bloat while preserving the 165-minute demo state.
- Hot query plans use the new ordered indexes with no temp B-tree.
- 2,000 synthetic activity sets stay under 8 MB and per-row footprint stays small.
- Agent threads with more than 1,000 or oversized snippets are capped with warnings while the original source file remains untouched.
