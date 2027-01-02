# Connected pilot (Release B) progress

> **Later change:** the direct Jira Cloud REST delivery, credentials and Docker mock described below were removed. Jira worklogs are now posted by the agent through its own Jira MCP server after approval in Daydiff. See [docs/jira-integration.md](docs/jira-integration.md) and decision 30 in [docs/decisions.md](docs/decisions.md).

Scope selected from `Daydiff.md` §3B and §7, driven by the request for agent-first MCP and Jira integration.

- [x] **MCP core** — official TypeScript SDK server, stdio transport, Streamable HTTP transport with bearer token, loopback/DNS-rebinding defaults, structured JSON tool results, profile restriction.
- [x] **MCP tools** — profile/source metadata, reviewed work list with selection IDs, deterministic reports, local Jira drafts, Jira status/preflight/reconcile, guarded submit of already-approved deliveries; no raw transcript tool and no approval tool.
- [x] **Jira client** — REST API v3 myself/serverInfo/configuration/mypermissions/issue/worklogs/add/update; Basic auth from environment only, no persisted credentials, timeouts and typed failures.
- [x] **Jira delivery journal** — pre-send journal, explicit human approval (UI/CLI only), local eligibility checks, remote duplicate warning, atomic SENDING claim, timeout→UNKNOWN→reconcile, no blind retry, partial batch handling, explicit correction flow.
- [x] **Local Jira mock** — Cloud-shaped REST v3 endpoints, auth/permission/time-tracking/remaining-estimate behavior, failure simulation, Dockerfile + Compose healthcheck.
- [x] **UI** — Jira delivery panel showing exact destination/payload, separate Approve click, submit approved, reconcile, reopen, discard, correction.
- [x] **Tests** — in-process integration tests, MCP stdio/HTTP tests, Docker end-to-end smoke, regression suite for Release A.
- [x] **Docs** — MCP setup/security/cloud access guidance, Jira setup, Docker testing, updated README/support matrix/decisions.

## Guardrails

- Human approval cannot be granted through MCP.
- MCP returns reviewed activity metadata and reports, never raw transcripts.
- Jira credentials come from `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`; never stored or logged.
- No production Jira calls during development or tests.
- Docker mock is clearly labelled local/synthetic and is not a real Jira connection.

## Verified in this workspace

Final run: **63 Vitest tests across 10 files**, **5 Playwright e2e tests**, actual Docker smoke passed (remote worklog 20001, 5400 s, remaining estimate 28800 preserved), typecheck/build/demo seed passed. Desktop packaging: unsigned macOS arm64 DMG/ZIP built + packaged smoke passed; Linux x64 AppImage/deb/rpm/tar.gz + Flatpak bundle built in Ubuntu 24.04 Docker; BSD portable install/demo smoke passed (see [docs/packaging.md](docs/packaging.md)).

- `tests/jira-integration.test.ts` — verification, disabled tracking/permissions, invalid credentials, draft/approval/submit, ADF comment, remaining-estimate preservation, duplicate blocking, duration-only/overlap rejection, partial batch, timeout→UNKNOWN→reconcile without second POST, no-remote reconciliation→FAILED→reopen→fresh approval, expired access/rate limit/permission denial/offline, correction PUT/supersede.
- `tests/mcp.test.ts` — safe tool inventory, profile restriction, no transcript/path leakage, bilingual reports, draft-but-no-approval guard, human-approved submit, correction draft guard, unconfigured status, Streamable HTTP bearer/Host/Origin, stdio via CLI.
- `tests/e2e/demo.spec.ts` — browser Jira verify→prepare→preflight→approve→submit against in-process synthetic mock.
- `npm run test:docker` — actual Docker 29.10.2 / Compose v5.8.1 run against `node:22-alpine` mock container.

## Remaining gaps

- No live Atlassian Jira Cloud sandbox test (mock only). This is the smallest connected-pilot blocker.
- No OAuth/hosted MCP relay; cloud access uses an authenticated HTTPS tunnel/reverse proxy to the user's token-protected local endpoint.
- Tempo, ICS recurrence, Cursor/OpenCode, searchable history, unfinished work, performance review drafts, signed launcher remain unimplemented Release B backlog.
