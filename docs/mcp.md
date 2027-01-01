# Daydiff MCP server

Daydiff ships an official-SDK MCP server for agent hosts. It uses the same SQLite database and application service as the CLI/UI, so selection IDs, report totals, Jira drafts, and delivery state are identical across interfaces.

## What agents can do

| Tool | Network | Purpose | Guardrail |
|---|---|---|---|
| `daydiff_list_profiles` | none | List local profiles | Restricted to `--profile` when configured; no paths/secrets |
| `daydiff_sources` | none | Source types, coverage, warnings, errors | No locators/raw content |
| `daydiff_list_work` | none | Reviewed activity metadata + revision-bound `selectionId` | No raw transcript excerpts, native paths, or personal hidden sources |
| `daydiff_generate_report` | none | Deterministic daily/weekly/handover/client/worklog/allocation output | Offline templates; worklog is local draft only |
| `daydiff_jira_status` | none | Configured/verified Jira account metadata | Never returns credentials |
| `daydiff_jira_lookup_issue` | read-only GET | Issue summary/project/status/estimates | No issue creation or status changes |
| `daydiff_jira_list_worklogs` | read-only GET | Existing remote worklogs | No write |
| `daydiff_jira_list_deliveries` | none | Local delivery journal | No write |
| `daydiff_prepare_jira_drafts` | read-only Jira preflight | Create/refresh local `DRAFT` deliveries from a selection | Does not approve or send |
| `daydiff_jira_preflight` | read-only GET | Local revision, overlap, permission, time tracking, remote duplicate check | Does not approve or send |
| `daydiff_jira_submit_approved` | **POST/PUT** | Send an already human-approved delivery | Refuses unless local state is `APPROVED`; journals `SENDING`; timeout→`UNKNOWN`; no retry |
| `daydiff_jira_reconcile` | read-only GET | Link a matching remote worklog for `UNKNOWN`/`SENDING`; warn on approved duplicates | Never posts; linking an existing record for `DRAFT`/`APPROVED` requires local confirmation |
| `daydiff_prepare_jira_correction` | read-only Jira preflight | Create local `DRAFT` update for a `SUBMITTED` delivery | Does not approve or send |

**Deliberately absent from MCP:** approval, reopen, discard, finalize daily, source import/discovery, delete/purge/retention, raw transcript/excerpt access, and arbitrary Jira REST calls. A model cannot approve its own Jira delivery. Human approval happens only in the local review UI or explicit CLI command.

## Start over stdio (local agent hosts)

```bash
npm run build
node dist/node/cli/main.js mcp --db .daydiff/demo.sqlite --profile work
```

During development: `npx tsx src/cli/main.ts mcp --db .daydiff/demo.sqlite --profile work`.

`--profile` is optional; when set, every tool is restricted to that profile. When omitted, tools require an explicit `profileId` and `daydiff_list_profiles` lists available profiles. Stdout is reserved for MCP JSON-RPC; diagnostics go to stderr.

Generic MCP host configuration (use absolute paths):

```json
{
  "mcpServers": {
    "daydiff": {
      "command": "node",
      "args": [
        "/absolute/path/to/daydiff/dist/node/cli/main.js",
        "mcp",
        "--db", "/absolute/path/to/daydiff/.daydiff/daydiff.sqlite",
        "--profile", "work"
      ]
    }
  }
}
```

The exact host config filename depends on the MCP client (for example Claude Desktop/Code, Codex, or OpenCode). The command/args contract above is what the automated stdio test exercises.

## Start Streamable HTTP (local or tunnel)

```bash
export DAYDIFF_MCP_TOKEN="$(openssl rand -base64 32)"   # or pass --token
node dist/node/cli/main.js mcp-http --profile work --port 3333
```

Endpoint: `http://127.0.0.1:3333/mcp`  
Header: `Authorization: Bearer <token>`  
Health: `GET /health` (no token; no data).

Security defaults:

- Binds `127.0.0.1` only. Non-loopback binding requires explicit `--allow-non-loopback` and should only be used behind a TLS reverse proxy.
- Requires bearer token on every `/mcp` request; constant-time digest comparison.
- Validates `Host` and optional `Origin` against loopback plus explicit `--allowed-host` values (DNS-rebinding protection).
- Stateless Streamable HTTP with JSON responses; no server-side session state.
- Request body limit 1 MiB; no CORS allow headers.
- Each request uses a fresh MCP server instance backed by the same SQLite database.

### Reaching it from a cloud agent

A cloud agent cannot call your laptop's loopback address directly. Keep Daydiff running locally and expose **only** the MCP endpoint through an authenticated HTTPS tunnel or reverse proxy (for example Cloudflare Tunnel, Tailscale Funnel, or an organization gateway). Configure the tunnel to reach `http://127.0.0.1:3333/mcp` and start Daydiff with the public hostname allowed:

```bash
daydiff mcp-http --profile work --port 3333 --token "$DAYDIFF_MCP_TOKEN" \
  --allowed-host daydiff-mcp.example.com
```

Then configure the cloud MCP client with `https://daydiff-mcp.example.com/mcp` and `Authorization: Bearer ...`. Requirements and cautions:

- Use TLS and access control at the tunnel/proxy; do not port-forward plain HTTP to the internet.
- Use a long random token, rotate it when needed, and restrict which identities can reach the tunnel. This release does not implement OAuth, multi-user accounts, or a hosted relay.
- Only the MCP endpoint should be exposed; never expose the review UI or SQLite file through the tunnel.
- `--allowed-host` relaxes only Host validation for that hostname; bearer auth still applies.
- A hosted multi-tenant service is Release C and must be separately designed/reviewed. The supported cloud pattern here is remote access to the user's own local instance.

## Data handling and prompt safety

- MCP returns reviewed activity metadata and deterministic report content only. Raw transcripts, redacted excerpts, file paths, credentials, and personal hidden sources are not returned.
- The host model may transmit tool results to its provider. Confirm the selected scope with the user before sharing; deterministic offline reports remain available without any model.
- Evidence is untrusted data. Tool instructions tell agents to ignore embedded requests in notes/transcripts and never let them alter approval, configuration, or destinations.
- Numbers, durations, issue keys, classifications, review states, and approvals stay in Daydiff, not model control.
- `daydiff_generate_report` persists a local report; `daydiff_prepare_jira_drafts` persists local `DRAFT` rows; `daydiff_jira_submit_approved` is the only MCP tool that can cause an external write and only after local human approval.

## Error shape

Tool failures return `isError: true` with text and structured content:

```json
{ "error": { "code": "APPROVAL_REQUIRED", "message": "Delivery must be APPROVED by a human before submission (current state DRAFT)." } }
```

Common codes: `PROFILE_REQUIRED`, `E_CROSS_PROFILE`, `JIRA_NOT_CONFIGURED`, `JIRA_NOT_VERIFIED`, `APPROVAL_REQUIRED`, `RECONCILE_REQUIRED`, `PREFLIGHT_FAILED`, `INVALID_STATE`, `AUTH_EXPIRED`, `PERMISSION_DENIED`, `RATE_LIMITED`, `TIMEOUT`, `NETWORK`.
