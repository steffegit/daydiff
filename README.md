<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/mark-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme/mark-light.svg">
    <img src="docs/assets/readme/mark-light.svg" alt="Daydiff" width="72">
  </picture>
</p>

<h1 align="center">Daydiff</h1>

<p align="center">Turn a day of agent threads, notes and meetings into a reviewed update, a timesheet and Jira worklogs. On your own machine.</p>

<p align="center">
  <a href="https://github.com/steffegit/daydiff/releases/latest">Download</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it-from-your-agent">MCP</a> ·
  <a href="#jira-worklogs">Jira</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <a href="https://github.com/steffegit/daydiff/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/steffegit/daydiff/ci.yml?branch=main&style=flat-square&label=ci"></a>
  <a href="https://github.com/steffegit/daydiff/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/steffegit/daydiff?style=flat-square"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"></a>
  <img alt="Node 22+" src="https://img.shields.io/badge/node-22%2B-3c873a?style=flat-square">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/hero-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme/hero-light.png">
  <img src="docs/assets/readme/hero-dark.png" alt="Daydiff showing Friday 8 January: a timeline, the evidence picked for the day, three reviewed activities with confirmed time, and a generated daily update in the right-hand panel.">
</picture>

Most of a working day is scattered across Claude Code and Codex sessions, notes, calendar events and tickets. Daydiff pulls those traces together so you can pick what counts, confirm how long it took, and send each audience only what it should see.

There is no account, no model key and no cloud service. Everything lives in a SQLite file on your computer.

## How it works

1. **Collect.** Daydiff reads the sources you allow: agent session files, your calendars, pull requests and reviews, notes and a Git log. It groups related evidence into activities and proposes a duration for each, and picks up new work by itself while the app is open.
2. **Review.** *Needs you* lists the few things only you can answer, such as an unconfirmed time or a missing issue key, each with a suggestion from your own sources. Accept them, adjust a task if you want, then *Confirm day*. Nothing is final until you say so.
3. **Share.** The output panel follows along: a daily update, weekly review, shift handover, client update, timesheet (also as a Harvest, Toggl or Clockify import) or finance allocation, in English or Romanian. A monthly report for your company saves as a PDF. *Log to Jira* is its own step: you approve the worklogs, and your agent posts them.

## Install

### Desktop app

Download the latest build from [Releases](https://github.com/steffegit/daydiff/releases/latest).

| Platform | File |
|---|---|
| macOS (Apple Silicon) | `daydiff-<version>-mac-arm64.dmg` |
| macOS (Intel) | `daydiff-<version>-mac-x64.dmg` |
| Windows | `daydiff-<version>-win-x64-setup.exe` |
| Linux | `.AppImage`, `.deb`, `.rpm`, `.flatpak` or `.tar.gz` (x64 and arm64) |
| FreeBSD, OpenBSD, NetBSD | `daydiff-<version>-bsd-portable.tar.gz` (needs Node 22+) |

> [!NOTE]
> Builds are not code-signed yet, so macOS and Windows will warn the first time you open the app. Checksums are in `SHA256SUMS.txt` on each release. Build details are in [docs/packaging.md](docs/packaging.md).

### From source

Requires Node.js 22 or newer.

```bash
git clone https://github.com/steffegit/daydiff.git
cd daydiff
npm install
npm run build
npm run demo      # opens a synthetic sample day in your browser
```

> [!TIP]
> The demo uses its own database at `.daydiff/demo.sqlite` and never scans your home folder or agent directories. Delete that file to start the demo over. Real use stores data in `~/.daydiff/daydiff.sqlite`.

## What you get

- **A day at a glance.** A sidebar of days (or a month calendar), a timeline of when the work happened, and the total you've confirmed.
- **Evidence you choose.** Pick individual threads, notes and events; personal items stay pinned out even when you select everything.
- **Time you confirm.** Proposed durations come from the evidence. You adjust them, split or merge activities, and add offline work.
- **Outputs per audience.** Each format leaves out what its reader shouldn't see: no rates in a daily update, no other clients in a client update. See [docs/outputs.md](docs/outputs.md).
- **Quick add.** Type `1h30 APP-42 review with Ana` into <kbd>⌘</kbd><kbd>K</kbd> to add offline work to the open day.
- **Rules you approve.** Move work from the same folder to the same project three times and Daydiff offers to do it for you from then on.
- **Optional AI suggestions.** Turn them on and your own Claude Code or Codex proposes issue keys and clearer titles with a fast model. Each one waits under *Needs you* until you accept it. See [docs/privacy.md](docs/privacy.md#ai-suggestions-opt-in).
- **Monthly report.** One page per month for your company: confirmed hours by project, issue and day, saved as a PDF.
- **Finance allocation.** Off unless your company needs it. A versioned policy suggests capex or opex treatment with exact decimal costs; a person approves every row.
- **Keyboard first.** <kbd>⌘</kbd><kbd>K</kbd> for the command palette, <kbd>⌘</kbd><kbd>,</kbd> for settings, <kbd>⌘</kbd><kbd>&#92;</kbd> to toggle the sidebar (Ctrl on Windows and Linux). One switch turns them all off.

<table>
  <tr>
    <td width="33%"><img src="docs/assets/readme/calendar.png" alt="Month calendar in the sidebar with a finance allocation CSV in the output panel"></td>
    <td width="33%"><img src="docs/assets/readme/confirm-time.png" alt="Activity editor with title, issue, project, context and confirmed minutes"></td>
    <td width="33%"><img src="docs/assets/readme/settings.png" alt="Provider settings with Claude Code expanded, showing the local folder and the consent checkbox"></td>
  </tr>
  <tr>
    <td>Month view and finance allocation</td>
    <td>Confirming time on an activity</td>
    <td>Providers, read only after consent</td>
  </tr>
</table>

### Sources

- **Agent sessions, read locally:** Claude Code, Codex, Cursor, OpenCode, GitHub Copilot CLI, Gemini CLI, Aider, Zed, Pi
- **Agents detected, imported from an export:** T3 Code, Windsurf, Muse, Kiro, Antigravity, Grok
- **Calendars:** Apple Calendar on macOS (including the iCloud, Google and Exchange accounts added to it), or the secret iCal address of Google Calendar, Outlook, iCloud or Fastmail; calendar CSV and `.ics` files
- **Code:** a read-only Git log, and your pull requests and reviews through the `gh` or `glab` CLI you're signed in to
- **Files:** text and Markdown notes, activity CSV, issue catalog CSV
- **Other:** manual entries and quick add

Formats and tested versions: [docs/sources.md](docs/sources.md).

## Use it from your agent

Daydiff ships an MCP server, so Claude Code, Codex, OpenCode, T3 Code and other MCP hosts can ask what you worked on and draft updates from reviewed data. Local stdio needs no token and no database path:

```json
{
  "mcpServers": {
    "daydiff": { "command": "daydiff", "args": ["mcp"] }
  }
}
```

`daydiff mcp config --host claude-code` prints the right snippet for your host (`generic`, `claude-code`, `claude-desktop`, `codex`, `opencode`, `t3-code`). Agents can read and prepare, but they cannot approve, import, delete or see raw transcripts. Streamable HTTP, tunnels and the tool list are covered in [docs/mcp.md](docs/mcp.md).

**No MCP?** Any agent that can run a shell command gets the same tools through `daydiff agent`. Each MCP tool is a subcommand with the same inputs and the same JSON output:

```bash
daydiff agent                                   # a short guide written for agents
daydiff agent list-work --date 2027-01-08       # items plus a selectionId
daydiff agent generate-report --selection-id sel_… --audience daily
```

### Instructions for your agent

[docs/agents.md](docs/agents.md) is written for agents to read: how to connect, which tool answers which request, how the Jira handoff goes, the rules it must follow and what each error means. Add it to a project's agent instructions in one step:

```bash
daydiff agent instructions --write AGENTS.md   # or CLAUDE.md; run it again to refresh
```

It goes between two `daydiff:agent-instructions` comment markers and leaves the rest of the file alone. Without `--write`, the command prints the Markdown. Shell details: [docs/cli.md](docs/cli.md#for-agents-without-mcp).

## Jira worklogs

Daydiff doesn't connect to Jira. Your agent does, with a Jira MCP server it already has. You approve the drafts in Daydiff, then ask the agent to log your time: it fetches only what you approved, posts each worklog and reports back, so nothing gets logged twice.

```text
prepare drafts  →  you approve in Daydiff  →  agent posts via its Jira MCP  →  agent marks them logged
```

With AI suggestions on, *Send with Claude Code* (or Codex) runs that step for you; the agent may only add worklogs, nothing else in Jira. Otherwise copy the prompt into any agent that has Jira. There are no Jira tokens or site settings in Daydiff. Details: [docs/jira-integration.md](docs/jira-integration.md).

## Command line

Everything in the app is also scriptable. Data goes to stdout, diagnostics to stderr.

```bash
daydiff list   --profile work --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json
daydiff daily  --profile work --selection "$SEL" --lang ro
daydiff export --profile work --selection "$SEL" --format allocation-csv
```

Commands, the empty-machine setup and error codes: [docs/cli.md](docs/cli.md).

## Privacy

- The UI binds to `127.0.0.1` only, with a per-session token, origin checks and a strict CSP.
- Sources are read only after consent, from approved folders, with symlink escapes rejected.
- Excerpts are redacted before indexing. Raw transcripts are not copied into the database or any export.
- Daydiff stores no Jira or other service credentials.
- Profiles are isolated from each other. You can delete evidence, set retention, or purge a profile; your original files are never touched.
- No telemetry. The only network use is what you add: calendar addresses you paste, `gh`/`glab` when you connect them, and your agent CLI when AI suggestions are on.
- The database is not encrypted at rest. Rely on your OS account and full-disk encryption.

More in [docs/privacy.md](docs/privacy.md), [docs/recovery.md](docs/recovery.md) and [SECURITY.md](SECURITY.md).

## Documentation

- **Using Daydiff:** [Command line](docs/cli.md) · [Outputs](docs/outputs.md) · [Sources](docs/sources.md) · [Support matrix](docs/support-matrix.md) · [Global settings](docs/global-settings.md)
- **Integrations:** [Instructions for agents](docs/agents.md) · [MCP](docs/mcp.md) · [Jira worklogs](docs/jira-integration.md)
- **Internals:** [Architecture](docs/architecture.md) · [Storage and performance](docs/performance-storage.md) · [Packaging](docs/packaging.md) · [Decisions](docs/decisions.md) · [Native rewrite](docs/blood-rewrite.md)
- **Trust:** [Privacy](docs/privacy.md) · [Recovery and retention](docs/recovery.md) · [Acceptance tests](docs/acceptance.md)

## Development

```bash
npm ci
npm run typecheck
npm test                  # unit tests (Vitest)
npm run test:e2e          # browser tests (Playwright); refreshes docs/screenshots
npm run desktop           # run the Electron app from source
npm run docs:screenshots  # regenerate the images in this README
npm run docs:agents       # regenerate docs/agents.md after changing src/agent/instructions.ts
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Status

Daydiff is early. The local review workflow, the MCP server, logging Jira worklogs through your agent, and the desktop builds work today. Tempo, calendar OAuth, shared team registers and multi-user approvals are not built yet.

<details>
<summary>Known limitations</summary>

- The Jira handoff has been tested with Daydiff's side only. How well it works also depends on the agent and the Jira MCP server you pair it with.
- Agent session readers were verified against sanitized, synthetic fixtures shaped like Claude Code and Codex output, not live installations.
- BSD execution and the Flatpak runtime launch still need validation on native systems. Windows, macOS Intel and Linux arm64 builds are produced by CI but haven't been tested by hand.
- Redaction is pattern based and will miss some things.
- The native rewrite is staged, not complete ([docs/blood-rewrite.md](docs/blood-rewrite.md)).

</details>

## License

The core is open source under [Apache-2.0](LICENSE). Anything under `commercial/` is reserved for future paid team features under a [separate license](LICENSE-COMMERCIAL.md); see [docs/licensing.md](docs/licensing.md). The Daydiff name and logo are covered by the [trademark policy](TRADEMARKS.md).
