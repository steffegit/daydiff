# Release A support matrix

| Area | Supported in Release A | Verification |
|---|---|---|
| Runtime | Node.js 22+ (LTS 22/24 intended), npm lockfile | Actually run: Node v25.1.0, npm 11.6.2 on macOS arm64. Node 22/24 LTS run is not yet verified. |
| Package | Single strict-TypeScript ESM package | `npm run typecheck`, `npm run build` |
| Storage | Local SQLite via better-sqlite3, versioned migrations, WAL + synchronous=NORMAL, PRAGMA optimize, bounded/truncated WAL, incremental auto-vacuum, owner-only permissions, storage stats + compact/vacuum | `tests/storage-performance.test.ts`, CLI/UI storage tools |
| Manual entry | Add offline activity + optional confirmed minutes directly in UI or `daydiff add` | Unit/integration test |
| UTF-8 text/Markdown | One `.md`/`.txt` file, optional frontmatter `date`/`work_date`, heading title | Unit test |
| Activity CSV | Header `external_id,date,title,project,issue,minutes,notes` plus optional `client`; row-level quarantine | Unit/CLI tests |
| Calendar CSV | Exact header `external_id,start,end,title,attendance,project`; offset-bearing timestamps; only `attended`/`confirmed`/`yes` propose time | Unit tests |
| Claude Code history | Local directory of `.jsonl`; message role/content, `sessionId`, timestamps; partial trailing record ignored with warning | Sanitized synthetic fixtures only |
| Codex history | Local directory of `.jsonl`; `session_meta.payload.id`, `response_item` messages, timestamps; partial trailing record ignored with warning | Sanitized synthetic fixtures only |
| OpenCode history | Local data directory; read-only `opencode.db` `session_message`/`message` rows or legacy `storage/message` JSON + parts; redacted threads, partial warnings | Sanitized synthetic fixtures only |
| GitHub Copilot CLI history | `~/.copilot/session-state/**/events.jsonl`; explicit user/assistant message events; redacted threads, partial warnings | Sanitized synthetic fixtures only |
| Pi history | `~/.pi/agent/sessions/**/*.jsonl`; `session` IDs and `message` entries; redacted threads, partial warnings | Sanitized synthetic fixtures only |
| Provider registry & settings | 11 providers (Claude Code, Codex, T3 Code, OpenCode, Cursor, Muse, GitHub Copilot CLI, Kiro, Antigravity/Gemini, Grok, Pi); availability-only detection; per-profile persisted preferences/consent; detection-only providers use manual text/CSV import | Unit/API tests; sanitized fixtures |
| Review exclusions | Persisted project/client/thread/evidence exclusions; never included by default selection, Select all, or reports; hidden/disabled sources remain pinned | Unit/API tests |
| Git metadata | Optional local repo, read-only `git log` hash/date/subject; commit = `implemented`, never deployment | Test with temporary local repo |
| Issue catalog CSV | Exact header `key,project,summary,status`; verified vs manually supplied unverified drafts | Demo + tests |
| Policy register | Versioned JSON v1.0, validated; UI form editor/file load + CLI import | Tests + e2e policy removal |
| Calendar invitations | Unconfirmed invitations never count as attendance | Unit test |
| Outputs | Daily, weekly, handover, client update, Jira local drafts, finance allocation review | Unit + e2e |
| Formats | Markdown, JSON, CSV; optional Excel BOM mode; formula neutralization | Unit + CLI tests |
| Languages | English, Romanian, optional Romanian no-diacritics | Unit + CLI + e2e |
| Review UI | React + Vite, loopback Node server, token + origin checks, desktop/mobile responsive | Playwright Chromium e2e |
| Agent Skill | Portable `skills/daydiff/SKILL.md`, CLI JSON routing | Frontmatter/content + CLI tests; host UI discovery not run |
| Desktop shell (Release B) | Electron 45; sandboxed loopback window; unsigned DMG/ZIP, Windows NSIS/ZIP, Linux AppImage/deb/rpm/tar.gz, Flatpak, BSD portable | macOS arm64 DMG/zip built + packaged smoke passed locally; Linux x64 packages + Flatpak bundle built in Ubuntu 24.04 Docker; Windows/macOS x64/Linux arm64 defined in CI matrix, not run locally |
| Platform tested | macOS arm64 | Linux x64 build in Docker; Windows/macOS x64/Linux arm64 CI not run locally; actual BSD OS not run |
| Browser tested | Playwright Chromium 161.0.8219.4 (Playwright 1.66.1) | e2e |
| MCP (Release B) | Official TypeScript SDK; stdio + token-protected Streamable HTTP; profile restriction; 13 safe tools | `tests/mcp.test.ts`, CLI stdio, HTTP bearer/Host/Origin tests |
| Jira Cloud (Release B) | REST v3 myself/serverInfo/configuration/mypermissions/issue/worklogs/add/update; env-only credentials; approval/reconcile/correction journal | `tests/jira-integration.test.ts`, UI e2e against synthetic mock, Docker smoke |
| Docker Jira mock (Release B) | Cloud-shaped synthetic REST v3 mock, `node:22-alpine` container, Compose healthcheck | `npm run test:docker` actually passed with Docker 29.10.2 / Compose v5.8.1 |
| Network (Release A core) | No runtime network calls for offline templates/demo | Fetch spy, Playwright request observer |
| Network (Release B opt-in) | Only explicit Jira commands/tools contact configured site; MCP HTTP is local/tunnel | Mock integration tests; no production calls |

## Explicitly unsupported (still backlog after the first Release B slice)

- Tempo, hosted/OAuth MCP relay, Jira issue creation/status changes/worklog deletion, multi-account Jira profiles, real Jira Cloud sandbox validation.
- ICS calendars with recurrence/exceptions; Google/Outlook/Teams/Slack/CRM integrations.
- Cloud-only chats and local formats not listed above (T3 Code, Cursor, Muse, Kiro, Antigravity/Gemini and Grok are detection-only with manual text/CSV import fallback). Live vendor installations were not validated; OpenCode/Copilot/Pi readers were verified against sanitized synthetic fixtures only.
- Native Electron BSD builds (portable Node-based POSIX/BSD tarball is provided instead); code signing/notarization (builds are intentionally unsigned).
- Hosted service, shared project register, authenticated finance approval, period locks, accounting export mappings.
- Encryption at rest, automatic backups, payroll, invoicing, billing, idle monitoring, rankings, keystroke logging, desktop screenshots, automatic accounting entries, silent submissions.
- Release B/C items not listed above remain backlog only and are not represented as connected or partially live. The Docker Jira mock is synthetic test infrastructure, not a live Jira connection.
