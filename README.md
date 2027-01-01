# Daydiff — Release A

Daydiff turns selected local work evidence into a reviewed daily update, editable timesheet, Jira worklog drafts, and project cost allocation for review. It is local-first, deterministic, bilingual (English/Romanian), and useful offline. No account, model key, credential, or paid service is required.

**Status:** Release A is implemented and locally runnable. The first Release B connected-pilot slice is also implemented: a token-protected MCP server (stdio + Streamable HTTP) for agent hosts and a Jira Cloud REST v3 worklog integration with explicit human approval, reconciliation, and a Docker-based local Jira mock. Other Release B/C integrations remain backlog; no unbuilt integration is presented as connected, and the Docker mock is clearly synthetic.

![Daydiff review ledger on desktop](docs/screenshots/review-desktop.png)

## Quick start

Requirements: Node.js 22+ and npm. The automated suite in this workspace actually ran on Node **v25.1.0**, npm **11.6.2**, macOS arm64. Node 22/24 LTS are the intended support lines; see [Known limitations](#known-limitations-and-smallest-remaining-blocker).

```bash
npm install
npm run build       # compiles the CLI/server and the React UI
npm run demo        # seeds the isolated synthetic demo and prints a loopback URL
```

Open the printed URL (it contains a per-session token). The demo uses the isolated database `.daydiff/demo.sqlite` and a frozen clock at **Monday 11 January 2027, 09:55 Europe/Bucharest**. Nothing reads your real Claude, Codex, Git, or home directories during the demo or tests.

To reset only the synthetic demo, stop the server and remove `.daydiff/demo.sqlite`; fixture files and exports are untouched. Re-running `npm run demo` without resetting preserves edits and re-imports create zero duplicates.

Useful scripts:

| Command | Purpose |
|---|---|
| `npm run demo` | Seed/keep the synthetic demo and launch the loopback review UI |
| `npm run demo:seed` | Print the demo summary JSON without starting a server |
| `npm run build` | Build server/CLI to `dist/node` and UI to `dist/web` |
| `npm run typecheck` | Strict TypeScript check |
| `npm test` | Vitest unit, integration, CLI, security, and acceptance tests |
| `npm run test:e2e` | Build, then run Playwright Chromium end-to-end tests (including the Jira UI against an in-process synthetic mock) and refresh screenshots |
| `npm run test:docker` | Build, start the Docker Jira mock, run the CLI Jira verify→draft→approve→submit→lookup smoke, then stop it |
| `npm run docker:jira:up` / `docker:jira:down` | Start/stop the local synthetic Jira REST v3 mock on `127.0.0.1:8089` |
| `npm run start` | Run the built CLI (`review --profile work`); requires `npm run build` first |
| `npm run desktop` / `desktop:smoke` | Run the Electron desktop shell from source / headless packaged-shell marker smoke |
| `npm run package:mac` / `package:win` / `package:linux` | Build unsigned desktop installers for the current host (DMG+ZIP / NSIS+ZIP / AppImage+deb+rpm+tar.gz) |
| `npm run package:flatpak` | Build the Flatpak bundle on Linux after the Linux desktop build (requires flatpak-builder + Electron2 base app) |
| `npm run package:bsd` | Build the portable POSIX/BSD tarball (Node 22+, no Electron) |

If Chromium is not already installed for Playwright, run `npx playwright install chromium` once. Tests make no network requests after dependency installation.

## The synthetic demonstration

1. `npm run demo` opens on **Friday 8 January 2027** in `Europe/Bucharest` (the previous configured working day for Monday morning).
2. The source strip lists readable/unreadable counts, pinned exclusions, coverage, and the client boundary. Five sources are present: two local agent threads about the customer portal, one pasted operations note, one attended calendar event, and one hidden personal thread. The personal thread is visibly pinned/excluded and never included by “Select all”.
3. Four selected evidence items form three activities. The portal activity cites both agent threads. Expand the portal activity to inspect both evidence links, edit its title, confirm its outcome/context, and confirm actual minutes. The workshop/follow-up item has no ticket and stays visible for matching.
4. Choose an audience and generate a preview. Switch EN/RO and toggle Romanian no-diacritics. Daily, weekly, handover, client update, Jira drafts, and finance review all render offline from the same reviewed selection.
5. Close/reopen the URL: the same reviewed activities, evidence links, unresolved item, and saved preview return. Repeating the import reports duplicates and creates no new entries. No Jira request is made.

Worked fixture result (frozen clock, manually confirmed time, fictional internal rate 120 RON/hour, synthetic policy `DEMO-1`):

| Work | Confirmed | Issue | Cost center | Suggestion | Cost |
|---|---:|---|---|---|---:|
| Two threads on the portal validation draft | 90 min | APP-42 | PRODUCT | CAPEX_CANDIDATE | 180.00 RON |
| Invoice export investigation note | 45 min | OPS-17 | SERVICE | OPEX_CANDIDATE | 90.00 RON |
| Confirmed pilot workshop + follow-up | 30 min | Unmatched | PRODUCT | UNCLASSIFIED | 60.00 RON |
| Hidden personal thread | 0 included | — | — | Excluded | Excluded |

**165 confirmed minutes · 330.00 RON estimated cost · two local Jira drafts totaling 135 minutes · 30 unmatched minutes visible · three finance rows, all `PENDING_REVIEW` with blank approved treatment.** Removing policy `DEMO-1` leaves 165 confirmed minutes unchanged and moves all three rows to `UNCLASSIFIED`.

The demo policy is a synthetic fixture loaded only by the demo. No policy ships as a real default.

## CLI

The built binary is `dist/node/cli/main.js` (package bin `daydiff`). From source use `npx tsx src/cli/main.ts`. Data goes to stdout as JSON/report/CSV; diagnostics go to stderr. Run `daydiff --help` for all commands and error codes.

Demo commands need the demo database explicitly:

```bash
DB=.daydiff/demo.sqlite
npx tsx src/cli/main.ts demo --no-serve
npx tsx src/cli/main.ts sources --profile work --db "$DB"
SEL=$(npx tsx src/cli/main.ts list --profile work --db "$DB" \
  --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json \
  | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).selectionId")
npx tsx src/cli/main.ts daily --profile work --selection "$SEL" --lang ro --db "$DB"
npx tsx src/cli/main.ts daily --profile work --selection "$SEL" --lang ro --no-diacritics --db "$DB"
npx tsx src/cli/main.ts worklog --profile work --selection "$SEL" --draft --json --db "$DB"
npx tsx src/cli/main.ts export --profile work --selection "$SEL" --format allocation-csv --db "$DB"
npx tsx src/cli/main.ts finalize --profile work --selection "$SEL" --db "$DB"
```

Note: `--yesterday` means the preceding calendar day (on Monday that is Sunday, not Friday). The demo opens Friday because “daily” with no finalized checkpoint means the previous configured working day; the explicit Friday window above selects the same evidence. The demo clock is frozen inside the `demo` server; plain CLI commands use the real clock unless `--now 2027-01-11T07:55:00Z` is supplied, so explicit `--start/--end` is recommended for reproducible demo commands.

Empty-machine analyst flow:

```bash
npx tsx src/cli/main.ts init --profile analyst --timezone Europe/Bucharest --root /path/to/notes --client-boundary Acme
npx tsx src/cli/main.ts import --profile analyst --type activity-csv ./activity.csv
npx tsx src/cli/main.ts import --profile analyst --type calendar-csv ./calendar.csv
npx tsx src/cli/main.ts import --profile analyst --type text ./note.md
npx tsx src/cli/main.ts list --profile analyst --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json
```

Direct interactive `import` invocation is explicit consent. Unattended runs must add `--consent`; `--unattended` without it fails with `E_CONSENT`. Paths must be inside the profile’s approved canonical roots; symlink escapes are rejected.

Error codes: `E_USAGE`, `E_CONSENT`, `E_PATH`, `E_PROFILE_NOT_FOUND`, `E_SELECTION_NOT_FOUND`, `E_SELECTION_STALE`, `E_CROSS_PROFILE`, `E_POLICY`, `E_VALIDATION`, `E_NOT_FOUND`, `E_INTERNAL`.

List responses contain `schemaVersion`, `profileId`, `window`, `coverage`, `items`, `warnings`, `nextCursor`, and `selectionId`. A selection binds profile, evidence IDs (and optionally chosen snippet IDs), activity revisions, window, and a 24-hour expiry. Stale, expired, deleted-evidence, and cross-profile selections are rejected.

## SQLite performance and storage

Daydiff uses `WAL + synchronous=NORMAL`, `PRAGMA optimize` on open/close, sort-aligned indexes for hot ledger queries, a bounded WAL (auto-checkpoint + 64 MB journal limit, truncated on clean close), incremental auto-vacuum for new databases, and capped indexed agent snippets (1,000 per thread × 4,000 chars). The “100× SQLite boost” research, measured numbers, and durability trade-off are documented in [docs/performance-storage.md](docs/performance-storage.md).

Storage tools:

```bash
daydiff storage --profile work --db .daydiff/demo.sqlite
daydiff compact --db .daydiff/demo.sqlite            # optimize + checkpoint/truncate WAL
daydiff compact --vacuum --db .daydiff/demo.sqlite   # reclaim free pages + enable incremental auto-vacuum
```

UI: **Sources & policy → Retention & recovery → SQLite storage** shows file/WAL/table/profile sizes and has Optimize/Vacuum buttons.

Measured footprint: demo database ~274 KB (~307 KB including `-shm`) after close; 2,000 typical activity sets under 8 MB; 10,000 sets 27.6 MB after checkpoint. Reaching 30 GB would require roughly 10 million typical activity sets or thousands of maximum-size capped threads — heavy use. Set `DAYDIFF_SQLITE_SYNC=FULL` if you prefer fsync-per-commit durability over write speed.

## Desktop app, DMG and cross-platform CI

An unsigned Electron desktop shell wraps the same local server/UI and stores its SQLite database in the OS user-data directory. GitHub Actions builds and uploads:

- macOS **arm64** and **x64**: unsigned DMG + ZIP (`CSC_IDENTITY_AUTO_DISCOVERY=false`, no Apple identity needed).
- Windows **x64**: NSIS installer + portable ZIP.
- Linux **x64** and **arm64**: AppImage, `.deb`, `.rpm`, `.tar.gz`, and Flatpak bundle.
- **BSD/POSIX**: portable `bsd-portable.tar.gz` for FreeBSD/OpenBSD/NetBSD with Node 22+ (`./install.sh` once). Electron has no native BSD target.

Workflows: `.github/workflows/ci.yml` (tests, e2e, Docker Jira smoke) and `.github/workflows/package.yml` (matrix packaging, artifact upload, GitHub Release + checksums on `v*` tags). Packaging is unsigned by design so you can sign/notarize yourself.

The macOS arm64 DMG was built and smoke-tested locally (`daydiff-0.2.0-mac-arm64.dmg`), and Linux/Flatpak builds were validated in Ubuntu 24.04 Docker. Full matrix, local commands, Flatpak details, BSD caveats, and what was/was not verified locally: [docs/packaging.md](docs/packaging.md).

## MCP for agents (Release B)

Agents can use Daydiff without opening the UI. Start the stdio MCP server for a local host:

```bash
node dist/node/cli/main.js mcp --db .daydiff/demo.sqlite --profile work
```

Or start token-protected Streamable HTTP on loopback:

```bash
DAYDIFF_MCP_TOKEN="$(openssl rand -base64 32)" node dist/node/cli/main.js mcp-http --profile work --port 3333
# endpoint: http://127.0.0.1:3333/mcp ; header: Authorization: Bearer <token>
```

MCP tools list profiles/sources/reviewed work, return revision-bound `selectionId`s, generate deterministic reports, prepare local Jira drafts, preflight, reconcile, and submit **already human-approved** deliveries. MCP has **no approval tool**, no raw transcript tool, no import/delete/purge tools, and is restricted to `--profile` when supplied. Raw transcripts, excerpts, paths, and tokens are not returned.

For cloud agents, keep Daydiff on the user's machine and expose only `/mcp` through an authenticated HTTPS tunnel/reverse proxy with `--allowed-host <public-hostname>`; the token still applies. This release is not a hosted multi-tenant service. Full setup, tool table, cloud boundary and security notes: [docs/mcp.md](docs/mcp.md).

## Jira Cloud worklogs (Release B)

Jira credentials come only from environment variables and are never stored or logged:

```bash
export JIRA_BASE_URL="https://your-site.atlassian.net"
export JIRA_EMAIL="you@example.com"
export JIRA_API_TOKEN="..."
```

```bash
daydiff jira verify --profile work
daydiff jira drafts --profile work --selection "$SEL"
daydiff jira preflight --profile work --id jira_...
daydiff jira approve --profile work --id jira_...      # explicit human approval, never via MCP
daydiff jira submit --profile work --id jira_...       # only APPROVED entries; timeout -> UNKNOWN
daydiff jira reconcile --profile work --id jira_...    # compares remote worklogs, never POSTs
```

The UI exposes the same workflow under **Sources & policy → Jira delivery** with the exact destination/payload, a separate Approve click, and Submit/Reconcile/Reopen/Correction controls. Drafts are journaled before sending; duplicate remote matches block posting; remaining estimate is preserved with `adjustEstimate=leave`; timeouts become `UNKNOWN` and require reconciliation before any retry; edited submitted entries use an explicit correction draft. No issue creation or status changes occur.

A synthetic Cloud-shaped Jira mock runs in Docker:

```bash
npm run test:docker       # actual Docker end-to-end smoke
npm run docker:jira:up    # keep mock running on http://127.0.0.1:8089
```

Mock credentials: `demo@example.invalid` / `local-demo-token`. It is test infrastructure, not a real Jira connection. Details: [docs/jira-integration.md](docs/jira-integration.md) and [docs/testing-docker.md](docs/testing-docker.md).

![Jira delivery UI with separate approval and synthetic local mock](docs/screenshots/jira-delivery.png)

## Outputs and disclosure boundaries

| Audience | Includes | Excludes by default |
|---|---|---|
| Daily | Reviewed outcomes, suggested next steps, blockers | Times, rates, issue keys, personal notes |
| Weekly | Consolidated achievements with opaque evidence refs | Unsupported metrics, duplicate bullets |
| Shift handover | Current state, attempted actions, pending checks, known owner | Guessed resolution/owner |
| Client update | Activities matching the profile client boundary | Other clients, internal costs, rates, personal data |
| Jira draft | Issue key, work date, confirmed duration, optional confirmed start, concise description | Raw chat, finance labels, speculative impact |
| Finance review | Allocation rows, reasons, policy version, exceptions, currency-separated totals | Transcripts, personal/unrelated work |

Formats: Markdown, JSON, CSV. `--excel` adds a UTF-8 BOM for spreadsheet-friendly opening. Spreadsheet exports neutralize formula-like user text (leading `=`, `+`, `-`, `@`, tab) with a leading apostrophe. Allocation CSV header:

```csv
work_date,entity,project,cost_center,activity_id,issue,description,confirmed_seconds,billability,budget_category,phase,suggested_treatment,policy_version,reason,review_state,approved_treatment,currency,estimated_cost,evidence_refs
```

Only opaque evidence IDs and redacted concise descriptions are exported—never full conversations, private paths, secrets, or credentials.

Romanian uses deterministic template wording and optional seeded/edited Romanian activity phrasing; arbitrary user-edited English facts are not machine-translated. When no Romanian phrase exists, the reviewed title is preserved so facts, issue IDs, and amounts never change.

## Time and allocation rules

- Time is stored as whole seconds; dates are UTC instants plus the originating IANA zone; work dates are local dates. Ranges are half-open and split at local midnight. DST day lengths are tested.
- Agent runtime is never human time. The provisional heuristic joins adjacent human interactions separated by at most the profile’s configurable `joinMinutes` (default 10), uses the elapsed interval without adding time after the last event, gives a lone prompt no duration, and ignores agent messages.
- Observed (proposed), confirmed, and unresolved overlap are shown separately. Overlapping intervals use union; the overlap amount stays in an unresolved bucket. Duration-only entries are flagged as impossible to check for overlap. Gaps are never filled to a daily target.
- Billability (`BILLABLE`, `NONBILLABLE`, `UNDECIDED`) is independent from treatment and is not inferred from client/project.
- A policy is a validated, versioned JSON document (entity, reporting basis, effective window, projects, rules, reviewer, source reference). Explicit exclusions beat positive rules; unknown project, out-of-window work, ambiguous/conflicting rules, or missing facts become `UNCLASSIFIED`. No policy means everything is unclassified.
- Budget category, suggested treatment, and approved treatment are separate. Release A always exports `PENDING_REVIEW` with blank approved treatment.
- Estimated cost uses decimal arithmetic: confirmed seconds × hourly cost rate ÷ 3600, rounded half-up at line level to the configured currency precision (2 decimals). Missing rate/currency leaves cost unknown. Currency/entity totals are never mixed.
- Mixed activities can be split into allocation lines only when seconds reconcile exactly. Splits persist and are re-evaluated against the current policy.

## Architecture

Single npm package, strict TypeScript, ESM:

- `src/contracts.ts` — versioned JSON contracts (`schemaVersion 1.0.0`, template version `A1`).
- `src/db/` + `migrations/` — SQLite (better-sqlite3), versioned SQL migrations, owner-only permissions, WAL.
- `src/sources/` — adapters (`text`, `activity-csv`, `calendar-csv`, `claude-code`, `codex`, `git`), registry, canonical-root consent checks.
- `src/index/` — repository and idempotent import/grouping/evidence resolution.
- `src/time/` — provisional human-time reconstruction and overlap union.
- `src/allocation/` — policy validation/classification and decimal cost allocation.
- `src/reports/` — deterministic audience templates, localization, Jira drafts, allocation CSV.
- `src/issues/` — local issue catalog CSV.
- `src/app/service.ts` — application service shared by CLI and UI.
- `src/cli/` — noninteractive CLI.
- `src/web/` — Node loopback server + React review UI.
- `src/demo/` — frozen synthetic fixture seeding.
- `src/mcp/` — official-SDK MCP server tools and Streamable HTTP transport.
- `src/integrations/` — Jira REST v3 client and delivery/approval/reconciliation state machine.
- `mock/jira/` + `docker-compose.yml` — synthetic Docker Jira mock for tests/manual exploration.
- `fixtures/demo/` — synthetic notes, JSONL sessions, calendar, issues, policy, extra CSV.
- `skills/daydiff/SKILL.md` — portable Agent Skill.
- `tests/` — Vitest suites (Release A + MCP/Jira) and Playwright e2e.

## Documentation

- [Support matrix](docs/support-matrix.md)
- [Blood native rewrite branch (staged, benchmark, remaining work)](docs/blood-rewrite.md)
- [SQLite performance tuning, storage footprint and compaction](docs/performance-storage.md)
- [Desktop packaging, DMG and cross-platform CI](docs/packaging.md)
- [MCP server, tools and cloud access](docs/mcp.md)
- [Jira Cloud integration and delivery state machine](docs/jira-integration.md)
- [Docker Jira mock and testing](docs/testing-docker.md)
- [Release B progress checklist](PROGRESS-B.md)
- [Sources and tested formats](docs/sources.md)
- [Privacy, security and encryption boundaries](docs/privacy.md)
- [Recovery, retention and failure behavior](docs/recovery.md)
- [Decisions and trade-offs](docs/decisions.md)
- [Acceptance gates and test mapping](docs/acceptance.md)
- [Progress checklist](PROGRESS.md)

## Known limitations and smallest remaining blocker

- Release B now includes MCP (stdio + Streamable HTTP) and Jira Cloud REST v3 worklog lookup/create/update with human approval and reconciliation. Still not implemented: Tempo, MCP hosted/OAuth relay, ICS recurrence, Cursor/OpenCode readers, CRM/calendar OAuth, shared register, authenticated multi-user approvals, period locks, accounting export mappings, payroll, billing, or hosted service. These remain backlog and are not mocked as connected.
- Jira was tested only against the local synthetic mock and in-process failure simulations, not against a live Atlassian site. Before production use, run the same flow against a dedicated Jira Cloud sandbox token; real site behavior/permissions may differ.
- MCP stdio and Streamable HTTP were tested with the official SDK client, including bearer/Host/Origin checks. A public cloud tunnel/provider was not configured in automated tests; the supported pattern is exposing the token-protected local endpoint through an authenticated HTTPS tunnel/reverse proxy.
- Agent JSONL readers were verified against the repository’s sanitized synthetic Claude Code/Codex-shaped fixtures and parser versions recorded in [docs/sources.md](docs/sources.md), not against live vendor installations. Format changes produce visible partial coverage, quarantine warnings, and manual-import fallback.
- Real host UI discovery for the Agent Skill was not run; frontmatter and CLI routing are automated-tested, with exact copy/uninstall steps in the skill.
- The SQLite database is local owner-only but **not encrypted at rest**. Redaction is pattern-based and imperfect; previews and manual deletion are provided.
- Automated verification actually ran on Node v25.1.0 (macOS arm64); the Docker smoke ran against the built `node:22-alpine` container. **Smallest remaining blocker before connected pilot deployment:** run the Jira workflow against a dedicated Jira Cloud sandbox token (the local Docker mock passes) and run the suite on Node 22/24 LTS, then validate the two agent readers against consented, sanitized real samples from those host versions. No feature gap blocks the local Release A/MCP demo.
