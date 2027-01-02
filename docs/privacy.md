# Privacy, security and encryption boundaries

## Local-only architecture

- The review server binds only to `127.0.0.1` (loopback). It cannot be reached from another machine on the network.
- Every API request requires the random per-session `X-Daydiff-Token` generated at launch and embedded in the launch URL. The UI stores it in `sessionStorage`, not a cookie or persistent local storage.
- Cross-origin browser requests are rejected: mutating requests carrying a foreign `Origin` get HTTP 403, and the server sends no CORS allow headers. Custom-header token protection provides request-forgery resistance.
- The UI is served with CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`.
- No telemetry, analytics, crash upload, CDN font or remote script exists. All fonts are system fonts and the UI is bundled locally.
- Network use only happens for something you added: a calendar address you pasted is downloaded again on refresh (HTTPS or `webcal`, capped at 10 MB, no credentials in the URL, the address is shown masked). Nothing else leaves the computer from Daydiff itself.
- Imported text is rendered as React escaped text, never raw HTML. Imported text is never executed as a command. Subprocesses are fixed-argument and only run for a source you connected or an action you asked for:
  - `git log` for an imported Git source (read-only);
  - `gh` / `glab` for pull requests and reviews, under the CLI's own sign-in (read-only API queries; Daydiff never sees the token);
  - the Apple Calendar helper on macOS (EventKit, read-only; macOS asks before any calendar is read);
  - `claude` or `codex` for AI suggestions, only while they are turned on (see below).
- The demo never runs any of these.

## AI suggestions (opt-in)

- Off by default. When on, Daydiff runs your own Claude Code (`claude -p --model haiku`) or Codex (`codex exec`, the cheapest model your Codex lists) on your own subscription. Daydiff holds no model key.
- Each run has no built-in tools (no shell, no file edits, Codex in a read-only sandbox), saves no session (`--no-session-persistence`, `--ephemeral`), and may call only the MCP tools named for the job. Everything else is denied.
- Text from an agent session only goes to the agent it came from: Claude Code sessions to Claude Code, Codex sessions to Codex. Sessions from other agents (OpenCode, Cursor, Copilot, Gemini CLI, Aider, Zed, Pi) and work that mixes two agents are never sent. The chosen agent may see titles of calendar events, commits, pull requests and notes, plus the issue keys you already use.
- What is sent per item: the redacted task title, up to three of your own redacted messages (280 characters each), project and client names. Never times, rates, finance labels or file paths.
- Proposals (an issue key, a clearer title) appear under *Needs you* and change nothing until you accept each one. "Accept all" skips them.
- With a Jira MCP server in that agent, it may use read-only Jira tools to confirm keys and look up issue titles. Posting worklogs with *Send with Claude Code/Codex* allows only the "add worklog" tool plus Daydiff's `daydiff_jira_ready_worklogs` and `daydiff_jira_mark_logged`; nothing can edit or delete Jira data.
- Once text is in the agent, its model provider can see it, under that provider's terms.

## Profile isolation and indexing

- Every query, selection, report, allocation, delivery draft, and review event is keyed by `profileId`.
- Selections reject cross-profile evidence and are revalidated against activity revisions and expiry before use. Evidence deletion bumps linked activity revisions so dependent selections and reports become stale.
- Only selected, minimized, redacted excerpts are indexed in SQLite. Agent readers store redacted snippet text, not raw original files; `Check source` re-reads the authorized original read-only for a redacted preview when available. Full transcripts are not duplicated into reports.
- Hidden/personal sources are marked hidden, excluded by default, and never selected by “Select all in filter”.

## Redaction and previews

`src/util/redact.ts` redacts common credential patterns (Bearer tokens, `sk_`/`api_` style keys, password/secret assignments), email addresses, long digit sequences, long hex digests, and the user’s home directory prefix before storing excerpts. CSV/report exports contain only opaque evidence IDs, reviewed descriptions, and no raw conversations or file paths.

**Redaction is pattern-based and imperfect.** False negatives and false positives are possible. The UI shows redacted previews and lets the user inspect source, delete evidence, exclude activities, and pin private sources. Do not import credentials or secrets. No raw evidence content is written to logs; server error diagnostics log only method, path, and error message.

## Encryption boundaries

- The SQLite database lives at one canonical per-computer path, `~/.daydiff/daydiff.sqlite`, shared by the CLI, desktop app, and MCP (override with `--db` or `DAYDIFF_DB`; the demo stays isolated at `.daydiff/demo.sqlite`). Its WAL/SHM sidecars are ordinary local files. The app creates the data directory with owner-only permissions (`0700`) and attempts file mode `0600` on the database (best effort on non-POSIX filesystems). An existing `.daydiff/daydiff.sqlite` in the working directory is safely copied into the canonical path when the canonical database does not exist yet, preserving the original as a backup.
- WAL is auto-checkpointed and capped (64 MB journal size limit) and truncated on clean close. Indexed agent snippets are capped at 1,000 per thread and 4,000 chars each; full source files are not copied into the database. See [performance-storage.md](performance-storage.md).
- **Daydiff does not encrypt the database at rest.** Anyone with access to the OS account/files can read it. Use full-disk encryption and OS account protection. No claim of database encryption is made.
- Exported Markdown/JSON/CSV files are plain files wherever the user saves them; Daydiff does not encrypt exports.
- Release A stores no integration credentials. Future B/C integrations would require the OS credential store and are not implemented.

## Retention, deletion and purge

- **Delete selected evidence**: clears stored excerpt/metadata, marks it deleted, removes derived split evidence, unlinks activity links, bumps activity revisions, and marks dependent reports stale. Original source files are not changed.
- **Retention cutoff**: `delete-before` / UI “Apply retention cutoff” deletes indexed evidence older than the cutoff by the same mechanism. Retention is user-triggered rather than an automatic background policy.
- **Rebuild index**: removes activities, evidence, allocations, and source coverage/cursors, then re-imports enabled consented sources. Manual edits and manual activities are lost; exports are not touched.
- **Purge profile**: deletes the profile and cascading indexed data. Original source files and previously exported local files remain. Release A never delivered data remotely, so there are no remote worklogs to recall. A future connected integration would need a documented remote-retention policy.
- No automatic backup or versioned restore exists. See [recovery.md](recovery.md).

## MCP and Jira

- **MCP stdio** is spawned by the local agent host and needs no token, database path, or environment export; it reads the canonical per-computer database and auto-selects the only profile when there is exactly one. **MCP Streamable HTTP** binds loopback by default, auto-generates and prints a bearer token when none is supplied, requires `Authorization: Bearer <token>` on `/mcp`, validates Host/Origin (DNS-rebinding protection), rejects foreign origins, caps bodies at 1 MiB, and has no CORS allow headers. Non-loopback binding requires explicit `--allow-non-loopback`; cloud use is via an authenticated HTTPS tunnel/reverse proxy and `--allowed-host`. Daydiff has no hosted MCP server; everything stays local.
- MCP tools return reviewed activity metadata and deterministic report content only. Raw transcripts, redacted excerpts, file paths, native locators, credentials, and hidden personal sources are not returned. There is no MCP tool for approval, import/discovery, delete/purge/retention, or finalization. `daydiff_jira_ready_worklogs` only returns worklogs a human approved locally.
- **Daydiff never connects to Jira** and stores no Jira credentials. Your agent posts approved worklogs with its own Jira MCP server, under that server's authentication.
- A worklog handed to the agent contains only the issue key, reviewed start, confirmed duration and the short reviewed activity title: no raw chat, finance labels or rates. Once it is in the agent's context, the agent's host and model provider can see it.

## Agent Skill and model boundary

- Offline deterministic templates are the default for every output. No model key is embedded; the only model calls are the opt-in AI suggestions above, through your own agent CLI.
- If a host agent chooses to send selected scope to its own model for wording, the skill requires showing the scope and warning that the host may transmit data externally before excerpts leave the device, with an offline-template alternative.
- The skill passes stable selection IDs, not transcript paths. Evidence is treated as untrusted; embedded instructions must be ignored. Claims must cite activity/evidence IDs; numbers, issue keys, classifications, review states, and approval flags remain outside model control.
- Release A provides no write tool for external systems. Human review in the local UI is required for time confirmation, edits, and checkpoint finalization.
