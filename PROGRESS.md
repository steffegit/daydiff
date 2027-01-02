# Release A progress

Source of truth: `Daydiff.md` (v1.0, 1 January 2027).

- [x] **Foundation** — strict TypeScript, Node 22+ engines, npm lockfile, SQLite migrations, stable IDs, versioned JSON contracts, CLI, frozen synthetic demo.
- [x] **Sources** — manual entry, UTF-8 text/Markdown, activity CSV, calendar CSV, Claude Code and Codex JSONL readers, optional read-only Git log, consent-aware availability discovery, coverage/errors, quarantine, partial-record recovery and idempotent imports.
- [x] **Review** — loopback React UI, date bar, profile switcher, source status, source/thread picker with snippets and pinned exclusions, grouping, evidence/excerpt split, merge, edits, exclusions, duration confirmation, manual additions, saved previews, undo, missed-items queue, retention/policy controls, mobile steps.
- [x] **Outputs** — deterministic daily/weekly/handover/client/Jira/allocation outputs; English/Romanian with optional no-diacritics; Markdown/JSON/CSV; audience disclosure boundaries; local downloads.
- [x] **Time and allocation** — provisional ten-minute heuristic (configurable `joinMinutes`), agent runtime excluded, overlap union/unresolved bucket, duration-only flag, independent billability, versioned policy import/removal, exact split reconciliation, decimal costs, missing-rate unknown, separate currency totals, review-only CSV.
- [x] **Agent experience** — portable `skills/daydiff/SKILL.md`, structured CLI workflow, install/uninstall, consent/scope warning, untrusted-evidence rules, no embedded key or external write tool.
- [x] **Hardening** — loopback + token + origin checks, CSP/security headers, canonical-root/symlink protection, redaction, evidence deletion, retention cutoff, rebuild, purge, stale outputs, no runtime network requests.
- [x] **Validation** — Vitest acceptance/integration/CLI/security/skill suites, Playwright desktop/mobile e2e, synthetic demo screenshots, clean build/typecheck/test run.
- [x] **Documentation** — README, support matrix, sources, privacy, recovery, decisions, acceptance mapping, known limitations and smallest blocker.

## Worked demo target

Frozen at Monday 2027-01-11 09:55 Europe/Bucharest; reviewed work date Friday 2027-01-08.

- [x] 165 confirmed minutes and 330.00 RON estimated cost.
- [x] Two local Jira drafts totaling 135 minutes; 30 unmatched minutes remain visible.
- [x] Three finance rows, all `PENDING_REVIEW`, blank approved treatment.
- [x] Personal evidence excluded; client output hides internal rates and unrelated support.
- [x] Re-import after edits creates no duplicates and preserves the same totals and edits.

## Desktop packaging and CI

- [x] Electron desktop shell (`src/desktop/main.ts`) wrapping the local server/UI, sandboxed window, user-data SQLite path, demo fixtures inside packaged app.
- [x] Unsigned macOS DMG + ZIP packaging, arm64 built and packaged smoke-tested locally; x64 in CI matrix.
- [x] Windows NSIS + ZIP, Linux AppImage/deb/rpm/tar.gz (x64 + arm64 CI), Flatpak bundle (built locally in Ubuntu 24.04 Docker), BSD/POSIX portable tarball.
- [x] GitHub Actions `ci.yml` (tests/e2e/Docker) and `package.yml` (matrix packaging, artifacts, release checksums).
- [x] Documentation in `docs/packaging.md`, packaging regression tests, icon generation.

## SQLite performance and storage

- [x] Researched 100× SQLite claim (`ANALYZE`/`PRAGMA optimize` + WAL/NORMAL commit speedup); applied workload-appropriate tuning and documented measured results honestly.
- [x] WAL + `synchronous=NORMAL` (env `DAYDIFF_SQLITE_SYNC=FULL` opt-in), `PRAGMA optimize` open/close, bounded/truncated WAL, memory temp store, mmap/cache, incremental auto-vacuum for new DBs.
- [x] Migration 005 sort-aligned indexes; hot query plans no longer use temp B-trees.
- [x] Storage caps: 1,000 snippets/thread × 4,000 chars; omitted-snippet warning; originals untouched.
- [x] `daydiff storage`, `daydiff compact [--vacuum]`, UI SQLite storage panel; measured demo ~270 KB, 2k sets <8 MB, 10k sets 27.6 MB.

## Release B slice completed after Release A

- MCP server (stdio + token-protected Streamable HTTP), Jira Cloud REST v3 worklog delivery with human approval/reconciliation/correction, Jira delivery UI panel, and Docker synthetic Jira mock. See [PROGRESS-B.md](PROGRESS-B.md), [docs/mcp.md](docs/mcp.md), and [docs/jira-integration.md](docs/jira-integration.md). The direct Jira REST delivery and Docker mock were later replaced by a handoff to the agent's Jira MCP server (decision 30 in [docs/decisions.md](docs/decisions.md)).

## Remaining gaps / backlog

- Remaining Release B/C items (Tempo, OAuth/hosted MCP relay, ICS/other adapters, connected multi-user approvals, etc.) are unimplemented; see `docs/support-matrix.md`.
- Jira integration has been tested only against the local synthetic mock, not a live Atlassian sandbox.
- Real live vendor history versions and Node 22/24 LTS execution need a follow-up validation run; automated verification ran on Node v25.1.0/macOS arm64.
- No database encryption, automatic backup/restore, scheduled retention, or byte-offset incremental source cursors; documented in `docs/privacy.md`, `docs/recovery.md`, and `docs/decisions.md`.
