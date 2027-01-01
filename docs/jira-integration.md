# Jira Cloud worklog integration (Release B)

Daydiff implements Jira Cloud REST API v3 issue lookup, worklog lookup, worklog creation, and worklog update with an explicit human approval and reconciliation workflow. Development and automated tests use only the local synthetic Jira mock; no production Jira writes are performed.

## Configuration and credentials

Credentials are read from the process environment at call time and are never written to SQLite, logs, reports, or MCP results:

```bash
export JIRA_BASE_URL="https://your-site.atlassian.net"
export JIRA_EMAIL="you@example.com"
export JIRA_API_TOKEN="..."          # Atlassian API token
export JIRA_TIMEOUT_MS="15000"       # optional
```

- `JIRA_BASE_URL` must be an HTTPS site origin with no path/query/fragment. Plain HTTP is accepted only for `localhost`/`127.0.0.1` mock testing.
- Basic authentication uses `email:apiToken`; the token is not printed by CLI/MCP/UI and is not stored in `jira_accounts`.
- Stored connection metadata is limited to site URL, account ID, display name, email, timezone, server version, time tracking/permission booleans, and verification time.
- Because credentials are not persisted, inject them from your OS keychain/session environment when launching Daydiff. Restarting without env credentials leaves drafts and journal intact but blocks remote calls.

## Connection verification

`daydiff jira verify --profile work` (or UI → Sources & policy → Jira delivery → Verify connection) calls:

| REST v3 endpoint | Checks |
|---|---|
| `GET /rest/api/3/myself` | Account identity/display name/email/timezone/active |
| `GET /rest/api/3/serverInfo` | Site base URL/version; warns on mismatch |
| `GET /rest/api/3/configuration` | `timeTrackingEnabled` |
| `GET /rest/api/3/mypermissions?permissions=BROWSE_PROJECTS,WORK_ON_ISSUES` | Browse and Work On Issues permissions |

A profile is verified only when identity is available, time tracking is enabled, Browse Projects and Work On Issues permissions are true, and the account is active. Timezone differences from the profile produce a warning; worklogs always send the reviewed explicit `started` instant, never a guessed time.

## Delivery workflow

1. **Prepare drafts** — `daydiff jira drafts --profile work --selection sel_...` or MCP `daydiff_prepare_jira_drafts` or UI “Prepare drafts from current selection”.
   - Uses confirmed time only, issue keys, reviewed start, activity title as concise description, and `adjustEstimate=leave`.
   - Stores a `jira_deliveries` row before any send, with unique local key `(destination, account, issue, time entry, entry revision, operation)` and payload digest.
   - Re-running preparation returns existing rows; a newer entry revision supersedes older `DRAFT` rows.
   - Does not approve or send.
2. **Preflight** — `daydiff jira preflight --profile work --id jira_...` or UI Preflight or MCP `daydiff_jira_preflight`.
   - Local: confirmed positive duration, reviewed start and end, resolved overlap (`overlapState = NONE`), unchanged entry revision/issue/start/duration, non-private/non-excluded activity, correction target present.
   - Remote (read-only): time tracking enabled, issue exists and accessible, Browse/Work permissions for the issue project, remaining-estimate snapshot, and existing worklogs compared for likely duplicates (same author, same start instant, same duration).
   - Returns exact destination and payload, issues, warnings, remote matches, issue summary, and remaining estimate.
3. **Human approval** — `daydiff jira approve --profile work --id jira_...` or UI separate “Approve draft” click.
   - Preflight must pass; `REMOTE_MATCH` blocks approval.
   - State becomes `APPROVED`, approver/time and payload digest are journaled.
   - **MCP has no approval tool.** Agents cannot approve their own draft.
4. **Submit approved** — `daydiff jira submit --profile work --id jira_...`, `--all-approved`, UI “Submit approved to Jira”, or MCP `daydiff_jira_submit_approved`.
   - Re-runs preflight before sending. Blocked preflight sends nothing and preserves state.
   - Atomically claims `APPROVED → SENDING` and increments attempts before the HTTP request; a concurrent claim is rejected.
   - `CREATE` calls `POST /rest/api/3/issue/{key}/worklog?adjustEstimate=leave&notifyUsers=false` with `started`, `timeSpentSeconds`, and an ADF document comment (`type: doc`, paragraph/text). `UPDATE` calls `PUT /rest/api/3/issue/{key}/worklog/{id}` with the same body.
   - Success stores remote worklog ID, remote seconds, timestamps, state `SUBMITTED`; corrections supersede the parent delivery.
   - Preserves remaining estimate by default (`adjustEstimate=leave`). The mock verifies remaining estimate is unchanged; real Jira must support `leave` (current REST v3 contract).
   - Never creates issues or changes issue statuses.
5. **Reconcile** — `daydiff jira reconcile --profile work --id jira_...` or UI/MCP.
   - Read-only GET worklogs; never POSTs.
   - `UNKNOWN`/`SENDING` with a match → `SUBMITTED` with remote ID; no second POST.
   - `UNKNOWN`/`SENDING` with no match → `FAILED` (`NO_REMOTE_MATCH`); reopen + fresh approval required before retry.
   - `APPROVED`/`DRAFT` with a likely match → returns warning and sets `REMOTE_MATCH`; only local explicit `--link-existing`/UI button links it.
6. **Reopen/discard/correction** — local CLI/UI only:
   - `jira reopen` only from `FAILED`; clears approval and returns `DRAFT`.
   - `jira discard` moves `DRAFT`/`APPROVED`/`FAILED` to `REJECTED`.
   - `jira correction --id <submittedId>` creates a `DRAFT` `UPDATE` delivery if reviewed time or activity title changed; human approval and preflight are required again.

## State machine

```
DRAFT ──approve──▶ APPROVED ──claim──▶ SENDING ──2xx──▶ SUBMITTED
  │                   │                   │                 │
  │                   │                   ├─timeout/network/5xx──▶ UNKNOWN
  │                   │                   └─401/403/404/429/400──▶ FAILED
  │                   └─preflight block──▶ stays APPROVED + error
  ├─discard──▶ REJECTED
  └─newer revision──▶ SUPERSEDED
UNKNOWN/SENDING ──reconcile──▶ SUBMITTED (match, no POST) | FAILED (no match)
FAILED ──reopen──▶ DRAFT (fresh approval required)
SUBMITTED ──correction approved/submitted──▶ parent SUPERSEDED
```

## Failure handling

| Failure | HTTP/condition | Delivery result | Draft preserved |
|---|---|---|---|
| Expired/invalid token | 401 | preflight blocked (`AUTH_EXPIRED`) while `APPROVED`; no POST | yes |
| Permission denied | 403 | preflight blocked or `FAILED` (`PERMISSION_DENIED`) | yes |
| Issue not found/access | 404 | preflight blocked (`ISSUE_NOT_FOUND`) | yes |
| Rate limit | 429 | `FAILED` (`RATE_LIMITED`, Retry-After journaled); no automatic retry | yes |
| Validation | 400/422 | `FAILED` (`VALIDATION`) | yes |
| Timeout after request may be accepted | client abort | `UNKNOWN` (`TIMEOUT`); must reconcile | yes |
| Network interruption | fetch error | `UNKNOWN` (`NETWORK`); must reconcile | yes |
| Jira 5xx | 500+ | `UNKNOWN` (`SERVER_ERROR`); must reconcile | yes |
| Offline before preflight | fetch error | preflight blocked (`NETWORK`), stays `APPROVED`, no claim/POST | yes |
| Partial batch | per-delivery loop | successful entries stay `SUBMITTED`; others keep their own state/error; no replay | yes |
| Duplicate likely remote | preflight match | approval blocked / submit blocked `REMOTE_MATCH`; no POST | yes |

## Tested contract and limitations

- REST v3 paths and payload shapes follow current Jira Cloud worklog docs (Context7 `/websites/developer_atlassian_cloud_jira_platform_rest_v3`): myself, serverInfo, configuration, mypermissions, issue, get/add/update worklog, ADF comment, `adjustEstimate` options.
- Automated tests and the Docker smoke use the local mock only. **No live Atlassian sandbox or production site was contacted.** Verify against a real Jira Cloud sandbox with a dedicated API token before production use.
- Not implemented: OAuth 3LO, Jira issue creation/status transitions, worklog deletion, attachments, custom fields, Tempo (separate provider), multi-account per profile, automated background sync.
- Real Jira may format `started` with an offset like `+0000`; Daydiff compares instants, not strings. Real Jira permissions keys may return `WORK_ISSUE` or `WORK_ON_ISSUES`; both are accepted.
- `jira_accounts` stores one verified account per profile. Changing site/account requires re-verification; old drafts mismatch and are blocked at preflight.
