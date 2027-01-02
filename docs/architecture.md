# Architecture

Daydiff is a single strict-TypeScript ESM package. The CLI, the desktop app, the browser UI and the MCP server all call the same application service on top of one local SQLite database.

```text
src/
  contracts.ts       versioned JSON contracts shared by every surface
  app/               application service used by CLI, web, desktop and MCP
  agent/             agent tools shared by the MCP server and `daydiff agent`
  db/                SQLite open, migrations, storage stats and compaction
  sources/           text, activity/calendar CSV, agent JSONL, Git, path safety
  providers/         agent provider registry: detection, local readers, exclusions
  index/             repository, idempotent import and grouping
  time/              human-time heuristic and overlap union
  allocation/        policy validation and classification, decimal costs, splits
  reports/           deterministic bilingual templates, Jira drafts, CSV
  issues/            issue catalog CSV
  integrations/      Jira worklog journal: drafts, approval, handoff to the agent
  settings/          global (per-computer) settings
  cli/               non-interactive CLI
  mcp/               MCP server on the official SDK, stdio and Streamable HTTP
  web/               loopback HTTP server and the React UI
    shell/           sidebar, day header, timeline, command palette
    settings/        full-page settings and its sections
  desktop/           Electron shell around the web UI
  demo/              frozen synthetic fixture seeding
  util/              CSV, ids, redaction, time helpers
migrations/          ordered SQLite migrations
fixtures/demo/       synthetic notes, sessions, calendar, issues, policy
packaging/           Flatpak manifest, wrapper, desktop entry, icon
scripts/             packaging, e2e server, README screenshots
skills/daydiff/      agent skill for using Daydiff from the CLI or MCP
commercial/          reserved for commercially licensed modules
blood-native/        staged native rewrite (see blood-rewrite.md)
tests/               Vitest suites and Playwright e2e
```

Design records and trade-offs live in [decisions.md](decisions.md).

## What each part does

| Area | Details |
|---|---|
| Sources | Manual entry, UTF-8 text and Markdown, activity CSV, calendar CSV, local agent session readers, optional read-only Git log, issue catalog CSV. Discovery asks for consent, canonicalizes roots, rejects symlink escapes, warns on partial records, quarantines bad input and re-imports without duplicates. See [sources.md](sources.md). |
| Review UI | React UI served on loopback, in English and Romanian. A sidebar of days with a month calendar, a timeline of the day, evidence selection with pinned exclusions, activity review with merge, split and undo, time confirmation, offline additions, and an output panel docked on the right. Settings cover sources, providers, clients and projects, policy, Jira, retention and storage. |
| Time and allocation | A provisional 10-minute human-interaction heuristic that leaves agent runtime out, overlap union with an unresolved bucket, duration-only entries, independent billability, a versioned policy register, exact split reconciliation and decimal costs per currency. |
| Outputs | Daily, weekly, shift handover, client update, Jira drafts and finance allocation. See [outputs.md](outputs.md). |
| MCP and agent CLI | One list of safe tools (`src/agent/tools.ts`) served two ways: zero-config MCP over stdio or Streamable HTTP, and `daydiff agent` for agents without MCP. No raw transcript, import, delete, purge, finalize or approval tool. Agent-facing instructions are generated from the same list (`src/agent/instructions.ts` → [agents.md](agents.md)). See [mcp.md](mcp.md) and [cli.md](cli.md#for-agents-without-mcp). |
| Jira | Daydiff makes no Jira requests. It drafts worklogs from confirmed time, a human approves them, and the agent posts them with its own Jira MCP server and reports back, so nothing is logged twice. See [jira-integration.md](jira-integration.md). |
| Desktop | Unsigned Electron builds for macOS, Windows, Linux (including Flatpak) and a BSD portable bundle. See [packaging.md](packaging.md). |

## Storage

The database is tuned as a local ledger:

- WAL with `synchronous=NORMAL` (set `DAYDIFF_SQLITE_SYNC=FULL` to fsync every commit)
- `PRAGMA optimize` on open and close, sort-aligned indexes, a bounded WAL truncated on clean close, incremental auto-vacuum
- Indexed agent snippets capped at 1,000 per thread and 4,000 characters each; original files stay where they are

Measured sizes: the demo database is about 274 KB, and 10,000 typical activity sets take about 27.6 MB. Reaching 30 GB would take roughly 10 million of them. Measurements and trade-offs are in [performance-storage.md](performance-storage.md).

## CI

- [`ci.yml`](../.github/workflows/ci.yml): typecheck, Vitest, Playwright e2e, build and demo seed.
- [`package.yml`](../.github/workflows/package.yml): native desktop build matrix on manual dispatch, `main` pushes and `v*` tags. Tagged runs publish a GitHub Release with installers, portable bundles, the source archive and `SHA256SUMS.txt`. The tag must match the `package.json` version.
