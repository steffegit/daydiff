# Privacy, security and encryption boundaries

## Local-only architecture

- The review server binds only to `127.0.0.1` (loopback). It cannot be reached from another machine on the network.
- Every API request requires the random per-session `X-Daydiff-Token` generated at launch and embedded in the launch URL. The UI stores it in `sessionStorage`, not a cookie or persistent local storage.
- Cross-origin browser requests are rejected: mutating requests carrying a foreign `Origin` get HTTP 403, and the server sends no CORS allow headers. Custom-header token protection provides request-forgery resistance.
- The UI is served with CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`.
- No telemetry, analytics, crash upload, CDN font, remote script, or runtime external request exists. All fonts are system fonts and the UI is bundled locally.
- Imported text is rendered as React escaped text, never raw HTML. Imported text is never executed as a command. The only subprocess is fixed-argument, read-only `git log` for an explicitly imported Git source.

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

## MCP and Jira (Release B)

- **MCP stdio** is spawned by the local agent host and needs no token, database path, or environment export; it reads the canonical per-computer database and auto-selects the only profile when there is exactly one. **MCP Streamable HTTP** binds loopback by default, auto-generates and prints a bearer token when none is supplied, requires `Authorization: Bearer <token>` on `/mcp`, validates Host/Origin (DNS-rebinding protection), rejects foreign origins, caps bodies at 1 MiB, and has no CORS allow headers. Non-loopback binding requires explicit `--allow-non-loopback`; cloud use is via an authenticated HTTPS tunnel/reverse proxy and `--allowed-host`. Daydiff has no hosted MCP server; everything stays local.
- MCP tools return reviewed activity metadata and deterministic report content only. Raw transcripts, redacted excerpts, file paths, native locators, credentials, and hidden personal sources are not returned. There is no MCP tool for approval, import/discovery, delete/purge/retention, or finalization. `daydiff_jira_submit_approved` only acts on a delivery already approved by a human locally.
- **Jira credentials** come from process environment (`JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`) and are never stored in SQLite, logs, reports, or MCP output. Stored `jira_accounts` metadata is non-secret (site, account ID/name/email, timezone, version, permission booleans). No integration credential is persisted in a custom store; inject secrets from the OS keychain/session environment.
- Jira payloads contain only issue key, reviewed start, confirmed duration, and concise reviewed activity description in ADF; no raw chat, finance labels, or internal rates. Only explicitly human-approved deliveries are sent. Timeouts become UNKNOWN and are reconciled read-only before any fresh approval/retry.
- The Docker Jira mock is synthetic local test infrastructure and uses fake credentials; it is never represented as a live Jira connection.

## Agent Skill and model boundary

- Offline deterministic templates are the default. No model key is embedded and Daydiff does not call a model.
- If a host agent chooses to send selected scope to its own model for wording, the skill requires showing the scope and warning that the host may transmit data externally before excerpts leave the device, with an offline-template alternative.
- The skill passes stable selection IDs, not transcript paths. Evidence is treated as untrusted; embedded instructions must be ignored. Claims must cite activity/evidence IDs; numbers, issue keys, classifications, review states, and approval flags remain outside model control.
- Release A provides no write tool for external systems. Human review in the local UI is required for time confirmation, edits, and checkpoint finalization.
