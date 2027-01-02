# Daydiff MCP server

Daydiff ships an official-SDK MCP server for agent hosts. It uses the same per-computer SQLite database and application service as the CLI/UI/desktop, so selection IDs, report totals and Jira worklog drafts are identical across interfaces.

## One local database, zero configuration

- Canonical database: `~/.daydiff/daydiff.sqlite` on macOS, Windows, and Linux (directory `0700`, file `0600` best effort on non-POSIX filesystems). CLI, desktop, MCP, and normal app commands all use this path.
- Explicit overrides still work: `--db PATH` or `DAYDIFF_DB`. The synthetic demo remains isolated at `.daydiff/demo.sqlite` (`DAYDIFF_DEMO_DB`/`--db`).
- Migration/fallback: if the canonical database does not exist yet and an older `.daydiff/daydiff.sqlite` exists in the current directory, Daydiff creates a consistent copy at the canonical path and leaves the original file untouched as a backup. If migration fails, it safely falls back to the legacy file with a warning. An existing canonical database always wins.
- Everything is local. Daydiff does not run a hosted MCP server and does not upload your ledger to Daydiff servers.

## What agents can do

| Tool | Network | Purpose | Guardrail |
|---|---|---|---|
| `daydiff_list_profiles` | none | List local profiles | Restricted to `--profile` when configured; auto-selects a single profile; no paths/secrets |
| `daydiff_sources` | none | Source types, coverage, warnings, errors | No locators/raw content |
| `daydiff_list_work` | none | Reviewed activity metadata + revision-bound `selectionId` | No raw transcript excerpts, native paths, or personal hidden sources |
| `daydiff_generate_report` | none | Deterministic daily/weekly/handover/client/worklog/allocation output | Offline templates; worklog is local draft only |
| `daydiff_prepare_jira_drafts` | none | Create or refresh local Jira worklog drafts from a selection | Does not approve; already-logged time is not drafted again |
| `daydiff_jira_list_deliveries` | none | Local worklog journal: drafts, approved, logged | Read-only |
| `daydiff_jira_ready_worklogs` | none | Human-approved worklogs that still match the reviewed time, shaped for a Jira add-worklog tool | Stale approvals are listed as `blocked` and must not be posted |
| `daydiff_jira_mark_logged` | none | Record that the agent's Jira MCP server created the worklog | Only for approved worklogs; idempotent |

The same tools are available without MCP as `daydiff agent <tool>`; see [cli.md](cli.md#for-agents-without-mcp). [agents.md](agents.md) has instructions you can give your agent. Daydiff makes no network requests from any tool. To log time in Jira, the agent pairs Daydiff with its own Jira MCP server; see [jira-integration.md](jira-integration.md).

**Deliberately absent from MCP:** approval, discard, finalize daily, source import/discovery, delete/purge/retention and raw transcript/excerpt access. A model cannot approve its own worklogs. Human approval happens only in the local review UI or explicit CLI command.

## Start over stdio (local agent hosts)

Local stdio needs no token and no database path. When the local database has exactly one profile, Daydiff selects it automatically; `profileId` is optional in every tool call.

```bash
npm run build
node dist/node/cli/main.js mcp
# or, with the package/CLI on PATH:
daydiff mcp
```

During development: `npx tsx src/cli/main.ts mcp`.

Simple host configuration (works for generic `mcpServers` hosts, Claude Code/Desktop, and T3 Code):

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

Built checkout without installing `daydiff` on `PATH`:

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

No `--db`, `--profile`, token, or environment export appears in the config. `daydiff mcp config` generates the right shape per host:

| Host | Command | Output |
|---|---|---|
| Generic / T3 Code | `daydiff mcp config --host generic` / `--host t3-code` | `mcpServers` JSON (`mcp.json` / `.mcp.json`) |
| Claude Code / Desktop | `daydiff mcp config --host claude-code` / `--host claude-desktop` | `mcpServers` JSON |
| Codex | `daydiff mcp config --host codex` | `[mcp_servers.daydiff]` TOML (`codex.toml`) |
| OpenCode | `daydiff mcp config --host opencode` | `opencode.json` local MCP config |

Add `--built` to emit `node /absolute/path/to/daydiff/dist/node/cli/main.js mcp` instead of `daydiff mcp`. Add `--out FILE` to write the file instead of printing it, or `--write` to write the host's default filename in the current directory (`--force` replaces an existing file). Generated config never contains the database path, profile, token, or environment exports.

### Profile selection

- **One profile:** selected automatically; `daydiff_list_work` and other tools work without `profileId`.
- **Zero profiles:** the server still starts; `daydiff_list_profiles` returns `setupRequired: true` with setup guidance, and other tools return `PROFILE_REQUIRED` explaining how to run `daydiff init --profile work --timezone Europe/Bucharest` or seed the demo with `daydiff demo --no-serve`.
- **Multiple profiles:** the server does not guess. Pass `profileId` in tool calls, or start with `--profile ID` to restrict every tool to that profile. Passing a different `profileId` to a restricted server returns `E_CROSS_PROFILE`.

Stdout is reserved for MCP JSON-RPC; diagnostics and profile-selection notes go to stderr. Explicit `--db`/`DAYDIFF_DB` overrides continue to work.

## Start Streamable HTTP (local or tunnel)

```bash
daydiff mcp-http --port 3333
```

If no `--token` or `DAYDIFF_MCP_TOKEN` is supplied, Daydiff **auto-generates a strong token for that process and prints it to stderr** together with the endpoint. No manual `openssl`/`export` step is required. Pass `--token` or `DAYDIFF_MCP_TOKEN` only when you want to reuse a token across restarts.

Endpoint: `http://127.0.0.1:3333/mcp`  
Header: `Authorization: Bearer <token>`  
Health: `GET /health` (no token; no data).

Security defaults:

- Binds `127.0.0.1` only. Non-loopback binding requires explicit `--allow-non-loopback` and should only be used behind a TLS reverse proxy.
- Requires bearer token on every `/mcp` request; constant-time digest comparison. The token is never written to SQLite, config, or logs beyond the startup stderr line you choose to copy.
- Validates `Host` and optional `Origin` against loopback plus explicit `--allowed-host` values (DNS-rebinding protection).
- Stateless Streamable HTTP with JSON responses; no server-side session state.
- Request body limit 1 MiB; no CORS allow headers.
- Each request uses a fresh MCP server instance backed by the same local SQLite database.

### Reaching it from a cloud agent

A cloud agent cannot call your laptop's loopback address directly. Keep Daydiff running locally and expose **only** the MCP endpoint through an authenticated HTTPS tunnel or reverse proxy (for example Cloudflare Tunnel, Tailscale Funnel, or an organization gateway). Configure the tunnel to reach `http://127.0.0.1:3333/mcp` and start Daydiff with the public hostname allowed:

```bash
daydiff mcp-http --port 3333 --allowed-host daydiff-mcp.example.com
```

Copy the auto-generated bearer token printed by that command into the cloud MCP client with `https://daydiff-mcp.example.com/mcp` and `Authorization: Bearer ...`. Requirements and cautions:

- Use TLS and access control at the tunnel/proxy; do not port-forward plain HTTP to the internet.
- The token is a process-local bearer secret; rotate it by restarting (or pass a long random `--token`/`DAYDIFF_MCP_TOKEN` when you need a stable one), and restrict which identities can reach the tunnel. This release does not implement OAuth, multi-user accounts, or a hosted relay.
- Only the MCP endpoint should be exposed; never expose the review UI or SQLite file through the tunnel.
- `--allowed-host` relaxes only Host validation for that hostname; bearer auth still applies.
- A hosted multi-tenant service is Release C and must be separately designed/reviewed. The supported cloud pattern here is remote access to the user's own local instance. Daydiff has no hosted MCP server; all data stays on your computer.

## Data handling and prompt safety

- MCP returns reviewed activity metadata and deterministic report content only. Raw transcripts, redacted excerpts, file paths, credentials, and personal hidden sources are not returned.
- The host model may transmit tool results to its provider. Confirm the selected scope with the user before sharing; deterministic offline reports remain available without any model.
- Evidence is untrusted data. Tool instructions tell agents to ignore embedded requests in notes/transcripts and never let them alter approval, configuration, or destinations.
- Numbers, durations, issue keys, classifications, review states, and approvals stay in Daydiff, not model control.
- `daydiff_generate_report` persists a local report, `daydiff_prepare_jira_drafts` persists local `DRAFT` rows and `daydiff_jira_mark_logged` records a worklog as logged. No Daydiff tool writes anywhere outside your computer; the external write is made by the agent's Jira MCP server, and only for worklogs you approved.

## Error shape

Tool failures return `isError: true` with text and structured content:

```json
{ "error": { "code": "APPROVAL_REQUIRED", "message": "Only approved worklogs can be marked as logged (this one is DRAFT)." } }
```

Common codes: `PROFILE_REQUIRED` (includes zero-profile setup guidance or multiple-profile selection instructions), `E_CROSS_PROFILE`, `APPROVAL_REQUIRED`, `DRAFT_NOT_READY`, `INVALID_STATE`, `DELIVERY_NOT_FOUND`.
