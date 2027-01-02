# Command line

Everything the desktop app does is also available from the `daydiff` CLI. Data goes to stdout as JSON, report text or CSV; diagnostics go to stderr. Run `daydiff --help` for the full command list.

From a checkout without the binary installed, replace `daydiff` with `npx tsx src/cli/main.ts` (source) or `node dist/node/cli/main.js` (after `npm run build`).

## Database

Normal CLI, desktop and MCP commands share one per-computer database at `~/.daydiff/daydiff.sqlite`, created with owner-only permissions. Override it with `--db <path>` or `DAYDIFF_DB`.

The synthetic demo is isolated at `.daydiff/demo.sqlite`. If an older `.daydiff/daydiff.sqlite` exists in the current directory and the canonical database does not, Daydiff migrates it and keeps the original file as a backup.

## Demo walkthrough

```bash
DB=.daydiff/demo.sqlite
daydiff demo --no-serve
daydiff sources --profile work --db "$DB"

SEL=$(daydiff list --profile work --db "$DB" \
  --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json \
  | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).selectionId")

daydiff daily    --profile work --selection "$SEL" --lang ro --db "$DB"
daydiff daily    --profile work --selection "$SEL" --lang ro --no-diacritics --db "$DB"
daydiff worklog  --profile work --selection "$SEL" --draft --json --db "$DB"
daydiff export   --profile work --selection "$SEL" --format allocation-csv --db "$DB"
daydiff export   --profile work --selection "$SEL" --format harvest-csv --out harvest.csv --db "$DB"
daydiff finalize --profile work --selection "$SEL" --db "$DB"
```

`export` also writes confirmed time for other trackers: `timesheet-csv` (Daydiff's own columns), `harvest-csv`, `toggl-csv` and `clockify-csv`. Each uses that product's import columns. Harvest matches entries by the name and Toggl and Clockify by the email set in Settings, General, Time trackers. Clockify dates are written as MM/DD/YYYY and times as 24-hour HH:MM; if your Clockify profile uses another date format, change it there before importing. Only confirmed time is exported.

A `selectionId` is bound to the revision it was created from. If the underlying activities change, commands that use it fail with `E_SELECTION_STALE` and you list again.

## Starting from an empty machine

```bash
daydiff init   --profile analyst --timezone Europe/Bucharest --root /path/to/notes --client-boundary Acme
daydiff import --profile analyst --type activity-csv ./activity.csv
daydiff import --profile analyst --type calendar-csv ./calendar.csv
daydiff import --profile analyst --type text ./note.md
daydiff list   --profile analyst --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json
```

Running `import` interactively counts as consent. Unattended runs need `--consent`; `--unattended` without it fails with `E_CONSENT`. Paths must sit inside approved canonical roots, and symlink escapes are rejected. Supported formats are listed in [sources.md](sources.md).

## Storage

```bash
daydiff storage --profile work
daydiff compact
daydiff compact --vacuum
```

See [performance-storage.md](performance-storage.md) for what these do and how large the database gets.

## For agents without MCP

`daydiff agent` serves the MCP tools as shell commands, for agents that can run a terminal but can't connect to an MCP server. Both come from one tool list, so names, inputs, results and guardrails are identical. There is no approve, import, delete or purge command here either.

```bash
daydiff agent                          # guide for agents: flow, rules, tool list
daydiff agent tools [--json]           # --json adds each tool's JSON Schema
daydiff agent <tool> --help            # what the tool does and its fields
daydiff agent <tool> [--field value]   # fields in kebab-case: --selection-id, --jira-worklog-id
daydiff agent <tool> --input '<json>'  # or --input - to read JSON from stdin
daydiff agent instructions [--write F] # agent instructions as Markdown, or add them to F
```

| Command | MCP tool |
|---|---|
| `daydiff agent list-profiles` | `daydiff_list_profiles` |
| `daydiff agent sources` | `daydiff_sources` |
| `daydiff agent list-work` | `daydiff_list_work` |
| `daydiff agent generate-report` | `daydiff_generate_report` |
| `daydiff agent prepare-jira-drafts` | `daydiff_prepare_jira_drafts` |
| `daydiff agent jira-list-deliveries` | `daydiff_jira_list_deliveries` |
| `daydiff agent jira-ready-worklogs` | `daydiff_jira_ready_worklogs` |
| `daydiff agent jira-mark-logged` | `daydiff_jira_mark_logged` |

MCP names work too (`daydiff agent daydiff_list_work`). Switches such as `--yesterday` take no value.

- **Output:** the tool's JSON result on stdout, exit code 0.
- **Errors:** `{"error": {"code", "message"}}` on stdout plus a one-line `[CODE] message` on stderr. Exit code 2 for usage or input problems (`E_USAGE`, `E_VALIDATION`), 1 for everything else.
- **Profiles:** optional with one profile. With several, pass `--profile-id`, or `--profile <id>` to pin every call the way `daydiff mcp --profile` does.
- **Database:** `--db PATH` or `DAYDIFF_DB`, as for every other command.

### Agent instructions

[agents.md](agents.md) holds the full instructions for agents: tools, common requests, the Jira handoff, rules and errors. `daydiff agent instructions` prints them. `daydiff agent instructions --write AGENTS.md` (or `CLAUDE.md`) adds them to a project's instruction file between `<!-- daydiff:agent-instructions:start -->` and `:end -->` markers. Running it again refreshes that block and leaves the rest of the file alone. The command prints `{"path", "action"}`, where action is `created`, `appended`, `updated` or `unchanged`.

If you'd rather keep your instructions short, one line is enough for an agent to find the rest:

```text
To see what I worked on or to draft updates and timesheets, run `daydiff agent` and follow its guide.
```

## Jira and MCP

- Jira worklog commands (`daydiff jira drafts | deliveries | approve | ready | mark-logged | discard`): [jira-integration.md](jira-integration.md). Daydiff never contacts Jira; your agent posts approved worklogs with a Jira MCP server.
- MCP server and host config (`daydiff mcp`, `daydiff mcp config`, `daydiff mcp-http`): [mcp.md](mcp.md)

## Error codes

| Code | Meaning |
|---|---|
| `E_USAGE` | Bad arguments or missing required flags |
| `E_CONSENT` | An unattended import ran without `--consent` |
| `E_PATH` | Path is outside an approved root or escapes through a symlink |
| `E_PROFILE_NOT_FOUND` | No profile with that id |
| `E_SELECTION_NOT_FOUND` | No selection with that id |
| `E_SELECTION_STALE` | The selection no longer matches the reviewed activities |
| `E_CROSS_PROFILE` | An id from one profile was used with another |
| `E_POLICY` | The allocation policy is invalid |
| `E_VALIDATION` | Input failed validation |
| `E_NOT_FOUND` | The requested record does not exist |
| `E_INTERNAL` | Unexpected failure; details go to stderr |

Jira commands can also return `DRAFT_NOT_READY`, `APPROVAL_REQUIRED`, `INVALID_STATE` and `DELIVERY_NOT_FOUND`; see [jira-integration.md](jira-integration.md#what-daydiff-checks).
