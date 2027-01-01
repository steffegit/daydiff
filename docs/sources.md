# Sources, adapters and tested formats

All adapters implement the same contract: `detect`, `preview`, `readSince`, `resolveEvidence`, `health`. Each stored source records its adapter parser version, locator, import cursor, coverage, and last error. Reading is read-only. Discovery checks known locations for availability only and never reads content.

## Authorization and path rules

- A profile has `authorizedRoots`. Imports require explicit consent (`--consent` for unattended CLI, consent checkbox in UI, `consent: true` in API).
- Paths are resolved with `realpathSync` and must be inside a canonical authorized root. Symlink escapes and `..` traversal outside roots are rejected with `E_PATH` / HTTP 403.
- Known discovery candidates are `~/.claude/projects` and `~/.codex/sessions`, shown with availability and a summary of what would be read. They are not imported until the user consents and supplies/enables the path.
- Original source files are never modified or deleted by import, delete, retention, rebuild, or purge.

## Adapter matrix

| Adapter | Parser version | Tested input | Behaviour | Unsupported / notes |
|---|---|---|---|---|
| `text` | `text-1.0` | UTF-8 `.md` / `.txt`; optional frontmatter `date:` or `work_date:`; `# Heading` title | One note evidence item, redacted excerpt, single human snippet; timestamp noon local from date or file mtime | Non-UTF-8/binary, `.docx`, `.pdf`, rich attachments. A lone note proposes no duration unless imported via activity CSV minutes. |
| `activity-csv` | `activity-csv-1.1` | Header `external_id,date,title,project,issue,minutes,notes` with optional `client` column (any position); dates `YYYY-MM-DD` | One evidence/activity per row; empty minutes = unknown (not zero); non-empty minutes = provisional proposed seconds; client/project strings link to profile-owned client/project entities; invalid rows quarantined individually with line warnings; re-imports preserve user corrections on existing activities | Unknown/missing required columns, duplicate columns, non-comma delimiters, non-UTF-8 encodings. Untrusted CSV cannot confirm time, set approval, or issue commands. |
| `calendar-csv` | `calendar-csv-1.0` | Exact header `external_id,start,end,title,attendance,project`; timestamps with `Z` or `±HH:MM` offset | Confirmed attendance (`attended`, `confirmed`, `yes`) proposes elapsed duration; unconfirmed invitations (`invited`, etc.) produce no time and a warning | All-day events, timezone-less timestamps, recurrence, ICS. |
| `claude-code` | `claude-jsonl-2.x-tested` | Local directory recursively read for `.jsonl`; lines shaped like `{type:"user"\|"assistant", sessionId, timestamp, message:{role, content}}` with string or `{type:"text", text}` array content | Groups a file into one thread; records human/agent snippets; extracts first issue key; redacts text; incomplete trailing JSONL line ignored with warning; unsupported JSON lines quarantined | Cloud-only chats, transcripts not exported to JSONL, binary/tool blocks, subagent-specific semantics beyond native session IDs, unknown future schema. Exact live Claude Code version was not validated. |
| `codex` | `codex-jsonl-0.x-tested` | Local directory recursively read for `.jsonl`; `session_meta` with `payload.id` and `response_item` messages with `payload.role` and content items containing `text`; timestamps | Same grouping/partial/quarantine behaviour as Claude reader | Cloud-only chats, non-message event schemas, live version differences. Exact live Codex CLI version was not validated. |
| `git` | `git-log-1.0` | Authorized local repository; fixed read-only `git -C <root> log --no-show-signature --format=...` | One evidence item per commit: hash, committer date, subject, issue key if present; status `implemented`; commit does not prove deployment | Diffs, file contents, uncommitted work, submodules, remote metadata, write operations. |
| Manual | `manual-1.0` | UI “Add offline work manually” or `daydiff add` | Creates a manual source evidence item and activity; optional confirmed seconds with origin `user` | No automatic inference. |

Issue catalog CSV is imported via `--type issue-catalog` / UI Sources; it is stored separately from evidence.

## Incremental parsing, rotation, recovery

- Evidence identity is `(profile, source, nativeId)`, with a content-digest update path. A repeated import with the same digest is counted as a duplicate and creates no activity or time entry.
- A file whose digest changed (for example after a broken session was completed) updates the existing evidence in place; grouping links are not duplicated.
- Claude/Codex session identity uses `sessionId`/`session_meta.payload.id`; files lacking it fall back to a path digest. Rotated files that repeat the same session ID deduplicate to one evidence row.
- Partially written JSONL: if the file has no trailing newline, the last line is ignored and a visible partial-coverage warning is recorded. Malformed complete lines are quarantined with line warnings. Remaining sources stay usable.
- A missing/unreadable source records `lastError` and coverage with `partial: true`; the UI shows it as unreadable and a warning. It is never interpreted as zero work.
- `readSince` receives the stored cursor and returns `nextCursor`; current file adapters are full-scan plus digest deduplication and return `null` cursors. Incremental byte cursors are not implemented.

## Grouping and evidence links

1. Exact issue key within the same profile and compatible client is strong evidence for grouping.
2. Without an issue key, same project plus normalized identical title is a deterministic match.
3. Weak signals (shared words, nearby timestamps) do not merge activities.
4. Conflicting clients prevent merge.
5. Hidden sources, profile exclusions, and personal/private pins create excluded activities and are never selected by default.
6. A user split (evidence-level or excerpt-level) preserves specific evidence: excerpt splitting derives a new evidence row containing only the selected snippets and trims the original to the remaining snippets. A user merge moves evidence and time entries, rejecting conflicting clients.
7. Activity edits retain `originalTitle`/`originalStatus` and an append-only review event with previous/new values.

## Status semantics

Supported statuses: `discussed`, `investigated`, `drafted`, `implemented`, `verified`, `delivered`, `blocked`, `unknown`. Imports infer a provisional status from explicit fields or deterministic keyword rules. A commit shows `implemented`, not deployment. Agent plans are discussion evidence. Reviewed user edits win; no report invents a completed claim without reviewed evidence.
