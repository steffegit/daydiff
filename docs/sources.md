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
| `claude-code` | `claude-jsonl-2.x-tested` | Local directory recursively read for `.jsonl`; lines shaped like `{type:"user"\|"assistant", sessionId, timestamp, message:{role, content}}` with string or `{type:"text", text}` array content | Groups a file into one thread; records human/agent snippets; names it with the `/rename` title (`custom-title`), then Claude Code's `ai-title`, then a cleaned first prompt; skips API request copies, meta lines, sidechains, lines without a timestamp and `subagents/` transcripts (they share the parent's session id); extracts first issue key; redacts text; incomplete trailing JSONL line ignored with warning; unsupported JSON lines quarantined | Cloud-only chats, transcripts not exported to JSONL, binary/tool blocks, subagent transcripts as separate work, unknown future schema. Checked against Claude Code 2.1 history files. |
| `codex` | `codex-jsonl-0.x-tested` | Local directory recursively read for `.jsonl`; `session_meta` with `payload.id` and `response_item` messages with `payload.role` and content items containing `text`; timestamps | Same grouping/partial/quarantine behaviour as Claude reader | Cloud-only chats, non-message event schemas, live version differences. Exact live Codex CLI version was not validated. |
| `opencode` | `opencode-local-1.0` | OpenCode data directory (`~/.local/share/opencode` or `OPENCODE_DATA_DIR`): `opencode.db` opened read-only with `session_message`/`message` tables, or legacy `storage/message/**/*.json` plus `storage/part/<messageId>/*.json` | Groups user/assistant rows into one redacted thread per session; ignores tool/usage rows; malformed JSON/timestamps quarantined with warnings | Cloud-only chats, unknown future OpenCode schemas, credentials/settings files. Verified against sanitized synthetic fixtures only. |
| `github-copilot` | `copilot-events-1.0` | `$COPILOT_HOME/session-state` or `~/.copilot/session-state`, `events.jsonl` files recursively | Reads explicit user/assistant message events into one redacted thread per session; ignores usage/unknown events; partial trailing JSONL and malformed lines warned/quarantined | Cloud-only chats, live CLI version differences, usage/credential files. Verified against sanitized synthetic fixtures only. |
| `pi` | `pi-jsonl-1.0` | Pi sessions directory (`PI_CODING_AGENT_SESSION_DIR`, `PI_CODING_AGENT_DIR/sessions`, or `~/.pi/agent/sessions`), `.jsonl` files recursively | Reads `session` IDs and `message` entries with user/assistant content into one redacted thread per session; partial/malformed lines warned/quarantined | Cloud-only chats, live Pi version differences, usage metadata. Verified against sanitized synthetic fixtures only. |
| `cursor` | `cursor-vscdb-1.0` | Cursor `User/globalStorage/state.vscdb` opened read-only; `cursorDiskKV` keys `composerData:<id>` (chat name, `createdAt`, `lastUpdatedAt`, `fullConversationHeadersOnly`) and `bubbleId:<chat>:<bubble>` (`type` 1 person / 2 agent, `text`, optional `createdAt`); older inline `conversation` arrays | One redacted thread per chat changed in the last 120 days. Messages without their own time are spread between the chat's start and last change only when that is at most 3 hours, otherwise they take the start time, so no time is proposed from a guess | Cloud/background agents, settings, credentials. Checked against a live Cursor database (structure only) and synthetic fixtures. |
| `gemini-cli` | `gemini-chats-1.0` | `~/.gemini/tmp/<project>/chats/session-*.json` (`{sessionId, messages:[{id, timestamp, type:"user"\|"gemini", content}]}`), `session-*.jsonl` (records, `$set`/`$patch`, `$rewindTo`) and the older `logs.json` prompt log | Groups messages by session; a prompt in both `logs.json` and the chat file counts once; `info`/`error`/`warning` entries ignored | Cloud chats, settings and credentials. Synthetic fixtures only. |
| `aider` | `aider-history-1.0` | `.aider.chat.history.md` files, up to four folders deep under the chosen code folder (`node_modules`, `.git`, build folders and hidden folders skipped) | A session starts at `# aider chat started at …` (local time); `####` lines are the person, `>` lines (tool output) are skipped, the rest is the agent. Message times are estimated the same way as Cursor; only the last session of a file ends at the file's change time | Input history (`.aider.input.history`), LLM logs. Synthetic fixtures only. |
| `zed` | `zed-threads-1.0` | Zed `threads/threads.db` opened read-only; `threads.data` JSON, zstd-compressed when `data_type='zstd'`; versions 0.2 (`role`/`segments`) and 0.3 (`User`/`Agent` content) | One redacted thread per Zed thread; hidden messages, tool calls and thinking skipped. Zed stores no per-message time, so times are estimated from `created_at`/`updated_at` as above | Text threads (the older assistant panel), settings. Checked against a live database (structure only) and synthetic fixtures. |
| `calendar-ics` | `calendar-ics-1.0` | `.ics` files: a downloaded secret iCal address (Settings, Sources, Calendars), an imported file, or the Apple Calendar export | Timed events from 120 days back to 14 days ahead. Recurring events are expanded (daily, weekly by day, monthly, yearly, with COUNT, UNTIL, EXDATE and moved occurrences). All-day, free (TRANSPARENT) and cancelled events are skipped. Tentative events, or ones where your own attendee entry is not ACCEPTED, show but propose no time. Your attendee entry is found by the timesheet email in Settings, or by the Apple helper's marker | Free/busy-only feeds, attachments, alarms. |
| Apple Calendar | helper `daydiff-calendar` | macOS 14 or later, Mac app: `native/macos/DaydiffCalendar.swift` reads EventKit read-only and writes a private `.ics` next to the database, which the `calendar-ics` reader imports | macOS asks for calendar access once. Covers every account added to Calendar (iCloud, Google, Exchange). Each occurrence keeps its own id | Reminders, calendar changes of any kind. Built by `npm run build:calendar-helper` (needs the Xcode command line tools); bundled into the Mac app. |
| `forge` | `forge-1.0` | Your pull requests and reviews from `gh api graphql` (GitHub contributions, 120 days) or `glab api events` (GitLab merge request events), saved as JSON next to the database | One evidence item per opened/merged pull request or review, titled like `Opened PR acme/portal#12: …`; issue key from the title or branch. Adds no time by itself | Comments, commits inside the PR, other people's activity. Daydiff never sees the CLI's token. |
| `git` | `git-log-1.0` | Authorized local repository; fixed read-only `git -C <root> log --no-show-signature --format=...` | One evidence item per commit: hash, committer date, subject, issue key if present; status `implemented`; commit does not prove deployment | Diffs, file contents, uncommitted work, submodules, remote metadata, write operations. |
| Manual | `manual-1.0` | UI “Add offline work manually” or `daydiff add` | Creates a manual source evidence item and activity; optional confirmed seconds with origin `user` | No automatic inference. |

Issue catalog CSV is imported via `--type issue-catalog` / UI Sources; it is stored separately from evidence.

## Provider registry

`src/providers/` defines the agent provider catalog used by onboarding and **Settings → Providers**. Each provider records its id, label, brand icon key, description, candidate local locations, availability-only detection, reader status, and explicit manual-import fallback. Detection only checks path availability (`statSync`) and never reads content. Cloud-only chats are never claimed as accessible.

| Provider | Local candidate locations | Reader status |
|---|---|---|
| Claude Code | `~/.claude/projects` (or `CLAUDE_CONFIG_DIR/projects`) | Local adapter `claude-code` |
| Codex | `~/.codex/sessions` (or `CODEX_HOME/sessions`) | Local adapter `codex` |
| OpenCode | `~/.local/share/opencode` (or `OPENCODE_DATA_DIR`, `XDG_DATA_HOME/opencode`) | Local adapter `opencode` |
| GitHub Copilot CLI | `~/.copilot/session-state` (or `COPILOT_HOME/session-state`) | Local adapter `github-copilot` |
| Pi | `~/.pi/agent/sessions` (or `PI_CODING_AGENT_SESSION_DIR`, `PI_CODING_AGENT_DIR/sessions`) | Local adapter `pi` |
| T3 Code | `~/.t3/userdata`, `~/.t3/dev` (or `T3CODE_HOME/...`) | Detection only; import via text/Markdown or activity CSV |
| Cursor | macOS `~/Library/Application Support/Cursor`, Linux `~/.config/Cursor`, Windows `%APPDATA%/Cursor` (or `CURSOR_DATA_DIR`), file `User/globalStorage/state.vscdb` | Local adapter `cursor` |
| Gemini CLI | `~/.gemini/tmp` (or `GEMINI_CLI_HOME/.gemini/tmp`) | Local adapter `gemini-cli` |
| Aider | A code folder such as `~/Developer`, `~/Projects`, `~/code`, `~/src`, `~/repos` (or the file in `AIDER_CHAT_HISTORY_FILE`) | Local adapter `aider` |
| Zed | macOS `~/Library/Application Support/Zed/threads`, Linux `$XDG_DATA_HOME/zed/threads`, Windows `%LOCALAPPDATA%/Zed/threads` | Local adapter `zed` |
| Windsurf | `~/.codeium/windsurf` | Detection only; chats use an undocumented binary format |
| Muse | `~/.muse/sessions`, `~/.muse` (or `MUSE_HOME`) | Detection only; import via text/Markdown or activity CSV |
| Kiro | `~/.kiro/sessions`, `~/.kiro` (or `KIRO_HOME`) | Detection only; import via text/Markdown or activity CSV |
| Antigravity | `~/.antigravity`, macOS `Application Support/Antigravity` | Detection only; import via text/Markdown or activity CSV |
| Grok | `~/.grok/sessions`, `~/.grok`, `~/.config/grok` (or `GROK_HOME`) | Detection only; import via text/Markdown or activity CSV |

Provider preferences (`enabled`, `consented`, chosen canonical `locator`) persist per profile in `provider_preferences`. Consented provider imports canonicalize the path, authorize only known candidates inside the user home (or paths already inside approved roots), reject symlink escapes, and reuse the idempotent import pipeline. Disabling a provider toggles its existing profile sources without deleting data. Choosing Aider approves the whole code folder it scans, so pick the narrowest folder that holds your repositories.

### Review exclusions

Providers stay enabled, while persisted `review_exclusions` rows exclude specific `project`, `client`, `thread` (evidence id or native session id), or `evidence` (evidence id) values from a day's default selection and reports. Pinned exclusions are shown in **Providers → Review exclusions**, are never included by “Select all”, and are filtered server-side from new selections and report generation. Hidden/disabled sources remain pinned as well.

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

## Session titles

Each record is named the way its app names the session: Claude Code's `/rename` or generated title, Codex's thread name (`~/.codex/session_index.jsonl`), Cursor's chat name, OpenCode's session title, Zed's thread summary and Gemini CLI's summary. Sessions without one use the first prompt, with pasted blobs, reminders and agent preambles removed, mentioned files shown by name and the home folder shortened to `~`.
