<p align="center">
  <img src="docs/assets/logo.svg" alt="Daydiff — Recover the day. Keep the evidence." width="760">
</p>

<p align="center">
  <strong>Turn local work evidence into a reviewed daily update, editable timesheet, Jira drafts and project cost allocation — without sending your work history to a cloud.</strong>
</p>

<p align="center">
  <a href="https://github.com/steffegit/daydiff/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/steffegit/daydiff/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/steffegit/daydiff/actions/workflows/package.yml"><img alt="Package desktop builds" src="https://github.com/steffegit/daydiff/actions/workflows/package.yml/badge.svg?branch=main"></a>
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue.svg">
  <img alt="Node 22+" src="https://img.shields.io/badge/node-22%2B-3c873a.svg">
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Flatpak%20%7C%20BSD-lightgrey.svg">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-you-get">Features</a> ·
  <a href="#mcp-for-agents">MCP</a> ·
  <a href="#jira-cloud-worklogs">Jira</a> ·
  <a href="#desktop-builds-and-ci">Downloads</a> ·
  <a href="#licensing">Licensing</a> ·
  <a href="#documentation">Docs</a>
</p>

![Daydiff review ledger](docs/screenshots/review-desktop.png)

## Why Daydiff

Most work happens across agent threads, notes, calendar events and tickets — not one tidy system. At the end of the day you still have to remember what happened, how long it took, which project pays for it, and what can safely be shared.

Daydiff gives you a **local review ledger**:

- **Recover a busy day in two minutes** — select the evidence that matters, review grouped activities, confirm actual time and generate the update.
- **Your evidence stays yours** — local SQLite, loopback-only UI, no account, no model key, no telemetry. Original transcripts are never copied wholesale into the database.
- **One reviewed set, many audiences** — daily update, weekly review, shift handover, client update, Jira worklog drafts and finance allocation review disclose only what each audience should see.
- **Agents can use it directly** — MCP over stdio or token-protected Streamable HTTP, with human approval kept outside the model.
- **Safe Jira writes** — local drafts, explicit approval, preflight, duplicate detection, timeout reconciliation and no blind retries.
- **Deterministic and offline** — English/Romanian templates, exact decimal costs, no hidden inference.

> **Status:** Release A is complete. The first Release B slice is complete too: MCP server, Jira Cloud REST v3 worklog workflow, desktop packaging and CI. Release B/C items such as Tempo, hosted OAuth relay, ICS recurrence, CRM integrations, shared team register and authenticated multi-user approvals remain backlog. The Docker Jira mock is synthetic test infrastructure, not a live Jira connection.

## Quick start

**Requirements:** Node.js 22+ and npm. No external accounts or paid services are required for the local demo.

```bash
git clone https://github.com/steffegit/daydiff.git
cd daydiff
npm install
npm run build
npm run demo
```

Open the printed loopback URL (it contains a per-session token). The demo seeds an isolated `.daydiff/demo.sqlite` at **Monday 11 January 2027, 09:55 Europe/Bucharest** and opens on **Friday 8 January 2027**. It never scans your real home, Claude, Codex or Git directories.

Reset only the synthetic demo by stopping the server and removing `.daydiff/demo.sqlite`. Re-running the demo without resetting preserves edits, and re-imports create zero duplicates.

Normal CLI, desktop, and MCP commands use one per-computer database at `~/.daydiff/daydiff.sqlite` (created with owner-only permissions). The demo stays isolated at `.daydiff/demo.sqlite`. Override the normal path explicitly with `--db` or `DAYDIFF_DB`; if an older `.daydiff/daydiff.sqlite` exists in the current directory and the canonical database does not, Daydiff safely migrates it and preserves the original file as a backup.

### Worked demo result

| Work | Confirmed | Issue | Cost center | Suggestion | Cost |
|---|---:|---|---|---|---:|
| Two local agent threads on the portal validation draft | 90 min | APP-42 | PRODUCT | CAPEX_CANDIDATE | 180.00 RON |
| Invoice export investigation note | 45 min | OPS-17 | SERVICE | OPEX_CANDIDATE | 90.00 RON |
| Confirmed pilot workshop + follow-up | 30 min | Unmatched | PRODUCT | UNCLASSIFIED | 60.00 RON |
| Hidden personal thread | 0 included | — | — | Excluded | Excluded |

**165 confirmed minutes · 330.00 RON estimated cost · two local Jira drafts totaling 135 minutes · 30 unmatched minutes visible · three finance rows, all `PENDING_REVIEW` with blank approved treatment.**

Removing the synthetic policy `DEMO-1` leaves confirmed time unchanged and moves all rows to `UNCLASSIFIED`.

## What you get

| Area | Highlights |
|---|---|
| **Sources** | Manual entry, UTF-8 text/Markdown, activity CSV, calendar CSV, Claude Code/Codex local JSONL readers, optional read-only Git log, issue catalog CSV. Consent-aware discovery, canonical-root/symlink protection, partial-record warnings, quarantine and idempotent re-import. |
| **Review UI** | React loopback UI with full English/Romanian internationalization and a persisted language dropdown: date bar, profile switcher, source status, thread picker with snippets/partial selection, pinned exclusions, edit, evidence/excerpt split, merge, undo, duration confirmation, manual additions, allocation line split, policy editor, retention/storage controls, saved drafts and mobile layout. |
| **Time & allocation** | Provisional 10-minute human-interaction heuristic, agent runtime excluded, overlap union with unresolved bucket, duration-only flag, independent billability, versioned policy register, exact split reconciliation, decimal costs, missing-rate handling and separate currency totals. |
| **Outputs** | Daily, weekly, shift handover, client update, Jira local drafts and finance allocation review; Markdown/JSON/CSV; English/Romanian with optional no-diacritics; spreadsheet formula neutralization; optional Excel BOM. |
| **MCP** | Official TypeScript SDK; zero-config local stdio (no token, DB path, or single-profile selection needed) + auto-token Streamable HTTP; host config helper; 13 safe tools; no raw transcript tool and no approval tool. |
| **Jira** | REST v3 identity/site/time-tracking/permission verification, issue and worklog lookup, ADF comments, remaining-estimate preservation, journaled drafts, explicit human approval, duplicate blocking, timeout→UNKNOWN→reconcile, corrections. |
| **Desktop & CI** | Unsigned macOS DMG/ZIP (arm64 + x64), Windows NSIS/ZIP, Linux AppImage/deb/rpm/tar.gz (x64 + arm64), Flatpak bundle, BSD portable tarball; GitHub Actions matrix and release checksums. |
| **SQLite** | WAL + `synchronous=NORMAL`, `PRAGMA optimize`, sort-aligned indexes, bounded/truncated WAL, incremental auto-vacuum, storage stats, `compact`/`vacuum`, capped agent snippets. |
| **Privacy** | Loopback binding, per-session token, origin checks, CSP, redaction before indexing, profile isolation, evidence deletion, retention cutoff, rebuild/purge, no runtime telemetry. |

## MCP for agents

Agents can use Daydiff locally with zero configuration. Daydiff uses one per-computer SQLite database at `~/.daydiff/daydiff.sqlite` (owner-only permissions), shared by the CLI, desktop app, and MCP. Local stdio needs **no token, no database path, and no profile** when that database has one profile — Daydiff selects it automatically.

**Stdio (local agent host):**

```bash
npm run build
node dist/node/cli/main.js mcp
# or after linking the package / installing the CLI:
daydiff mcp
```

Generic host config — also the shape used by Claude Code/Desktop, T3 Code, and `mcpServers` JSON hosts:

```json
{
  "mcpServers": {
    "daydiff": {
      "command": "daydiff",
      "args": ["mcp"]
    }
  }
}
```

For a built checkout without installing the binary, use the absolute built path (still no `--db`, `--profile`, token, or environment exports):

```json
{
  "mcpServers": {
    "daydiff": {
      "command": "node",
      "args": ["/absolute/path/to/daydiff/dist/node/cli/main.js", "mcp"]
    }
  }
}
```

Generate host config automatically instead of hand-editing:

```bash
daydiff mcp config --host claude-code      # generic | claude-code | claude-desktop | codex | opencode | t3-code
daydiff mcp config --host codex --built    # node + dist/node/cli/main.js
daydiff mcp config --host opencode --out opencode.json
daydiff mcp --help
```

If the canonical database has **zero profiles**, MCP tools return a helpful setup message (`daydiff init --profile work --timezone Europe/Bucharest` or `daydiff demo --no-serve`). With **multiple profiles**, pass `profileId` in tool calls or start with `--profile <id>`. Explicit `--db`/`DAYDIFF_DB` overrides still work, and the synthetic demo remains isolated at `.daydiff/demo.sqlite`.

**Streamable HTTP (local or authenticated tunnel):**

```bash
node dist/node/cli/main.js mcp-http --port 3333
# endpoint: http://127.0.0.1:3333/mcp
# token:    auto-generated and printed to stderr with the endpoint
# header:   Authorization: Bearer <token>
```

No manual token export is required. Pass `--token` or `DAYDIFF_MCP_TOKEN` only when you want to reuse a token across restarts. Streamable HTTP binds loopback only and requires bearer auth on every `/mcp` request. For cloud agents, keep Daydiff on your machine and expose only `/mcp` through an authenticated HTTPS tunnel/reverse proxy with `--allowed-host <public-hostname>`. **There is no hosted Daydiff server; everything stays local.**

Tools cover profiles, sources, reviewed work with revision-bound `selectionId`s, deterministic reports, Jira status/lookup/worklogs, draft preparation, preflight, guarded submission, reconciliation and correction drafts. MCP deliberately has **no approval, import, delete, purge, finalize or raw-transcript tool**. `daydiff_jira_submit_approved` only sends a delivery a human already approved in the local UI or CLI.

Full guide: [docs/mcp.md](docs/mcp.md).

## Jira Cloud worklogs

Credentials are read only from environment variables and are never stored or logged:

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
daydiff jira submit --profile work --id jira_...       # only APPROVED; timeout -> UNKNOWN
daydiff jira reconcile --profile work --id jira_...    # compares remote worklogs, never POSTs
```

The same workflow is in **Settings → Jira delivery** with exact destination/payload preview, separate Approve click, Submit, Reconcile, Reopen, Discard and Correction controls.

![Jira delivery UI](docs/screenshots/jira-delivery.png)

**Safety properties:** pre-send journal, unique local key, atomic `SENDING` claim, remaining estimate preserved with `adjustEstimate=leave`, likely remote duplicates block posting, timeout/network/5xx become `UNKNOWN` and require read-only reconciliation, 4xx failures preserve drafts, corrections use an explicit `UPDATE` draft that supersedes the parent, and no issue creation or status changes occur.

A synthetic Cloud-shaped Jira mock runs in Docker:

```bash
npm run test:docker       # actual Docker end-to-end smoke
npm run docker:jira:up    # keep mock running on http://127.0.0.1:8089
```

Mock credentials: `demo@example.invalid` / `local-demo-token`. It is synthetic test infrastructure, not a real Jira connection. Docs: [docs/jira-integration.md](docs/jira-integration.md) · [docs/testing-docker.md](docs/testing-docker.md).

## Desktop builds and CI

An unsigned Electron desktop shell wraps the same local server/UI. GitHub Actions builds:

| Platform | Artifacts |
|---|---|
| macOS arm64 + x64 | `daydiff-<version>-mac-<arch>.dmg`, `.zip` |
| Windows x64 | NSIS installer + portable `.zip` |
| Linux x64 + arm64 | AppImage, `.deb`, `.rpm`, `.tar.gz`, `.flatpak` |
| BSD / POSIX | `daydiff-<version>-bsd-portable.tar.gz` for FreeBSD/OpenBSD/NetBSD with Node 22+ |

Builds are **unsigned by design** (`CSC_IDENTITY_AUTO_DISCOVERY=false`, mac `identity: null`) so you can sign/notarize them yourself.

Workflows:

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — typecheck, Vitest, Playwright e2e, build/demo seed, Docker Jira smoke.
- [`.github/workflows/package.yml`](.github/workflows/package.yml) — native matrix on `workflow_dispatch`, `main` pushes and `v*` tags; uploads artifacts and publishes tagged GitHub Releases with DMGs, installers, portable bundles, source archive, GitHub source links and `SHA256SUMS.txt`. Tag `v0.2.0` must match `package.json` version.

Local packaging commands: `npm run desktop:smoke`, `npm run package:mac`, `npm run package:win`, `npm run package:linux`, `npm run package:flatpak`, `npm run package:bsd`.

Full details, Flatpak notes and what was/wasn't verified locally: [docs/packaging.md](docs/packaging.md).

## SQLite performance and storage

Daydiff is tuned for a local ledger, not a data warehouse:

- WAL + `synchronous=NORMAL` (set `DAYDIFF_SQLITE_SYNC=FULL` for fsync-per-commit durability)
- `PRAGMA optimize` on open/close, sort-aligned indexes, bounded WAL (64 MB limit, truncated on clean close), incremental auto-vacuum, memory temp store, 16 MB cache, 256 MB mmap
- Indexed agent snippets capped at **1,000 per thread × 4,000 chars**; original files stay in place

Measured:

- Demo database: **~274 KB** (~307 KB including `-shm`), 0-byte WAL after close
- 2,000 typical activity sets: **under 8 MB**
- 10,000 typical activity sets: **27.6 MB** after checkpoint (~2.76 KB each)
- 30 GB would require roughly **10–11 million typical activity sets** — heavy use

```bash
daydiff storage --profile work --db .daydiff/demo.sqlite
daydiff compact --db .daydiff/demo.sqlite
daydiff compact --vacuum --db .daydiff/demo.sqlite
```

UI: **Settings → Retention & storage** shows friendly disk usage with Tidy up/Reclaim actions, and **Settings → Advanced & developer** shows file/WAL/table/profile diagnostics.

Research, measurements and durability trade-offs: [docs/performance-storage.md](docs/performance-storage.md).

## CLI

Data goes to stdout as JSON/report/CSV; diagnostics go to stderr. Run `daydiff --help` for all commands and error codes.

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

Empty-machine analyst flow:

```bash
npx tsx src/cli/main.ts init --profile analyst --timezone Europe/Bucharest --root /path/to/notes --client-boundary Acme
npx tsx src/cli/main.ts import --profile analyst --type activity-csv ./activity.csv
npx tsx src/cli/main.ts import --profile analyst --type calendar-csv ./calendar.csv
npx tsx src/cli/main.ts import --profile analyst --type text ./note.md
npx tsx src/cli/main.ts list --profile analyst --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json
```

Direct interactive `import` is explicit consent. Unattended runs need `--consent`; `--unattended` without it fails with `E_CONSENT`. Paths must be inside approved canonical roots; symlink escapes are rejected.

Error codes: `E_USAGE`, `E_CONSENT`, `E_PATH`, `E_PROFILE_NOT_FOUND`, `E_SELECTION_NOT_FOUND`, `E_SELECTION_STALE`, `E_CROSS_PROFILE`, `E_POLICY`, `E_VALIDATION`, `E_NOT_FOUND`, `E_INTERNAL`, plus Jira codes `JIRA_NOT_CONFIGURED`, `JIRA_NOT_VERIFIED`, `PREFLIGHT_FAILED`, `APPROVAL_REQUIRED`, `RECONCILE_REQUIRED`, `INVALID_STATE`, `AUTH_EXPIRED`, `PERMISSION_DENIED`, `RATE_LIMITED`, `TIMEOUT`, `NETWORK`.

## Outputs and disclosure boundaries

| Audience | Includes | Excludes by default |
|---|---|---|
| Daily | Reviewed outcomes, suggested next steps, blockers | Times, rates, issue keys, personal notes |
| Weekly | Consolidated achievements with opaque evidence refs | Unsupported metrics, duplicate bullets |
| Shift handover | Current state, attempted actions, pending checks, known owner | Guessed resolution/owner |
| Client update | Activities matching the profile client boundary | Other clients, internal costs, rates, personal data |
| Jira draft | Issue key, work date, confirmed duration, optional confirmed start, concise description | Raw chat, finance labels, speculative impact |
| Finance review | Allocation rows, reasons, policy version, exceptions, currency-separated totals | Transcripts, personal/unrelated work |

Allocation CSV header:

```csv
work_date,entity,project,cost_center,activity_id,issue,description,confirmed_seconds,billability,budget_category,phase,suggested_treatment,policy_version,reason,review_state,approved_treatment,currency,estimated_cost,evidence_refs
```

Only opaque evidence IDs and redacted concise descriptions are exported — never full conversations, private paths, secrets or credentials. `--excel` adds a UTF-8 BOM; formula-like user text is neutralized with a leading apostrophe.

## Architecture

Single strict-TypeScript ESM package:

```text
src/
  contracts.ts       versioned JSON contracts
  db/                SQLite open/migrations/storage stats + compaction
  sources/           text, activity/calendar CSV, Claude/Codex JSONL, Git, safety
  index/             repository + idempotent import/grouping
  time/              human-time heuristic, overlap union
  allocation/        policy validation/classification, decimal costs, splits
  reports/           deterministic bilingual templates, Jira drafts, CSV
  issues/            issue catalog CSV
  app/               shared application service
  cli/               noninteractive CLI
  web/               loopback server + React review UI
  desktop/           Electron shell
  mcp/               official-SDK MCP server + Streamable HTTP
  integrations/      Jira REST v3 client + delivery state machine
  demo/              frozen synthetic fixture seeding
migrations/          ordered SQLite migrations
fixtures/demo/       synthetic notes, sessions, calendar, issues, policy
mock/jira/           synthetic Docker Jira REST v3 mock
packaging/           Flatpak manifest, wrapper, desktop entry, icon
blood-native/        staged native Blood kernel (branch blood-rewrite)
tests/               Vitest suites + Playwright e2e
```

Design records: [docs/decisions.md](docs/decisions.md).

## Privacy and security

- Review UI binds **127.0.0.1 only**, requires a per-session token and rejects foreign origins; CSP and security headers are set.
- MCP stdio is local-only and needs no token; MCP HTTP auto-generates a bearer token when omitted and enforces Host/Origin checks; loopback by default, `--allowed-host` for authenticated tunnels.
- Paths are canonicalized and restricted to approved roots; symlink escapes are rejected.
- Evidence excerpts are redacted before indexing; raw transcripts are not duplicated into SQLite or exports.
- Profiles are isolated in every query, selection, report and delivery.
- Evidence deletion/retention/rebuild/purge are available; original source files are never deleted.
- Jira credentials come from environment only and are never stored or logged.
- SQLite is **not encrypted at rest**; use OS account protection and full-disk encryption.
- No telemetry, analytics or runtime external requests for the offline core.

Details: [docs/privacy.md](docs/privacy.md) · [docs/recovery.md](docs/recovery.md) · [SECURITY.md](SECURITY.md).

## Licensing

Daydiff uses an **open-core** model: the community core is open source, and future team/enterprise options can be licensed commercially.

| Scope | License | What it means |
|---|---|---|
| Community core (everything outside `commercial/`) | **Apache-2.0** (`LICENSE`) | Free to use, modify, distribute and commercialize, with patent grant and attribution. OSI-approved open source. |
| Commercial modules (`commercial/`, future paid options) | **Commercial License** (`LICENSE-COMMERCIAL.md`) | Separate paid license for enterprise/team capabilities. Template — have counsel review before selling. |
| Name, wordmark, logo | **Trademark policy** (`TRADEMARKS.md`) | Forks may not confuse users about origin or imply endorsement. |

Currently shipped local MCP, Jira, UI, CLI, SQLite and Docker mock are Apache-2.0. Planned commercial options include hosted MCP relay, SSO/SCIM/RBAC/audit, shared project register and approvals, enterprise retention/accounting mappings, signed builds, priority support and custom integrations.

See [docs/licensing.md](docs/licensing.md) for the model, contribution terms and commercial checklist. This is project policy, not legal advice.

## Documentation

- [MCP server, tools and cloud access](docs/mcp.md)
- [Jira Cloud integration and delivery state machine](docs/jira-integration.md)
- [Docker Jira mock and testing](docs/testing-docker.md)
- [Desktop packaging, DMG and cross-platform CI](docs/packaging.md)
- [SQLite performance tuning, storage footprint and compaction](docs/performance-storage.md)
- [Blood native rewrite branch (staged, benchmark, remaining work)](docs/blood-rewrite.md)
- [Sources and tested formats](docs/sources.md)
- [Support matrix](docs/support-matrix.md)
- [Privacy, security and encryption boundaries](docs/privacy.md)
- [Recovery, retention and failure behavior](docs/recovery.md)
- [Decisions and trade-offs](docs/decisions.md)
- [Acceptance gates and test mapping](docs/acceptance.md)
- [Licensing model](docs/licensing.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Trademarks](TRADEMARKS.md)
- [Progress: Release A](PROGRESS.md) · [Release B](PROGRESS-B.md)

## Development and verification

```bash
npm ci
npm run typecheck
npm test              # 73 tests across 11 files
npm run test:e2e      # 5 Playwright tests, refreshes screenshots
npm run test:docker   # actual Docker Jira mock smoke
npm run build
npm run demo:seed
```

Packaging verification performed locally: macOS arm64 DMG/ZIP built unsigned and packaged app smoke passed; Linux x64 AppImage/deb/rpm/tar.gz and Flatpak bundle built in Ubuntu 24.04 Docker; BSD portable install/demo smoke passed. Windows, macOS x64, Linux arm64 and actual GitHub Actions runs are defined in the CI matrix and should be validated on their native runners.

## Known limitations

- Release B/C backlog still unimplemented: Tempo, hosted/OAuth MCP relay, ICS recurrence, CRM/calendar OAuth, shared team register, authenticated multi-user approvals, period locks, accounting export mappings, payroll, billing, hosted service. Provider registry supports local readers for Claude Code, Codex, OpenCode, GitHub Copilot CLI and Pi; T3 Code, Cursor, Muse, Kiro, Antigravity/Gemini and Grok are detection-only with manual text/CSV import fallback.
- Jira was tested against the local synthetic mock and failure simulations, not a live Atlassian site. Validate with a dedicated Jira Cloud sandbox token before production use.
- Agent JSONL readers were verified against sanitized synthetic Claude Code/Codex-shaped fixtures, not live vendor installations.
- Actual BSD OS execution and Flatpak runtime launch remain to be validated on native environments.
- The Blood rewrite is staged, not complete; see [docs/blood-rewrite.md](docs/blood-rewrite.md).
- SQLite is local owner-only but not encrypted at rest; redaction is pattern-based and imperfect.

**Smallest remaining blocker before connected pilot deployment:** validate the Jira workflow against a dedicated Jira Cloud sandbox, run the suite on Node 22/24 LTS, and validate the two agent readers against consented sanitized real samples.
