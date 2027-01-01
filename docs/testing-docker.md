# Local Jira mock and Docker testing

The repository includes a Cloud-shaped Jira REST v3 mock in `mock/jira/server.mjs` with a Dockerfile and `docker-compose.yml`. It is synthetic test infrastructure, **not a real Jira connection**.

## Start and stop

```bash
npm run docker:jira:up      # docker compose up -d --build --wait jira-mock
docker compose ps
curl http://127.0.0.1:8089/health
npm run docker:jira:down    # docker compose down -v
```

The container listens on host port `8089` → container `8080`, runs as the non-root `node` user, and has a Node-based healthcheck.

## Run the end-to-end Docker smoke

```bash
npm run test:docker
```

This builds the project, starts/waits for the Docker mock, then uses the built CLI against a temporary `.daydiff/docker-smoke.sqlite` demo database to:

1. seed the synthetic demo (165 min / 330 RON / two drafts),
2. verify Jira connection (identity, time tracking, permissions),
3. prepare two local DRAFT deliveries,
4. preflight `APP-42` (issue lookup, remaining estimate 28800 s),
5. explicitly approve one draft,
6. submit only that approved draft and capture remote worklog ID,
7. confirm exactly one remote worklog with 5400 seconds,
8. confirm remaining estimate is still 28800 s.

The script stops the mock in a `finally` block. Set `KEEP_JIRA_MOCK=1` to leave it running for manual exploration.

## Manual UI/CLI session against Docker

Terminal 1:

```bash
npm run docker:jira:up
```

Terminal 2 (server with Jira env):

```bash
export JIRA_BASE_URL=http://127.0.0.1:8089
export JIRA_EMAIL=demo@example.invalid
export JIRA_API_TOKEN=local-demo-token
npm run build
npx tsx src/cli/main.ts demo --port 4173
```

Open the printed UI URL, go to **Sources & policy → Jira delivery**, verify connection, prepare drafts, preflight, approve, submit. Or CLI:

```bash
export DB=.daydiff/demo.sqlite
npx tsx src/cli/main.ts jira verify --profile work --db "$DB"
SEL=$(npx tsx src/cli/main.ts list --profile work --db "$DB" --start 2027-01-07T22:00:00Z --end 2027-01-08T22:00:00Z --json | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).selectionId")
npx tsx src/cli/main.ts jira drafts --profile work --selection "$SEL" --db "$DB"
ID=$(npx tsx src/cli/main.ts jira deliveries --profile work --state DRAFT --db "$DB" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).deliveries.find(d=>d.issueKey==='APP-42').id")
npx tsx src/cli/main.ts jira preflight --profile work --id "$ID" --db "$DB"
npx tsx src/cli/main.ts jira approve --profile work --id "$ID" --db "$DB"
npx tsx src/cli/main.ts jira submit --profile work --id "$ID" --db "$DB"
npx tsx src/cli/main.ts jira worklogs --profile work --issue APP-42 --db "$DB"
```

For an agent MCP session, add the Jira env and run:

```bash
node dist/node/cli/main.js mcp --db .daydiff/demo.sqlite --profile work
```

## Mock credentials and endpoints

Defaults in `docker-compose.yml`:

- Base URL: `http://127.0.0.1:8089`
- Basic auth: `demo@example.invalid` / `local-demo-token`
- Account: `mock-account-1` (`Demo Jira User`, timezone `Europe/Bucharest`)
- Issues: `APP-42` (Customer Portal, remaining 28800 s), `OPS-17` (Internal Operations, remaining 14400 s)

Implemented routes (all `/rest/api/3/*` require Basic auth):

- `GET /health`
- `GET /rest/api/3/myself`
- `GET /rest/api/3/serverInfo`
- `GET /rest/api/3/configuration`
- `GET /rest/api/3/mypermissions`
- `GET /rest/api/3/issue/{key}`
- `GET /rest/api/3/issue/{key}/worklog` (startAt/maxResults pagination)
- `POST /rest/api/3/issue/{key}/worklog` (`adjustEstimate=leave|auto|new|manual`, ADF comment)
- `PUT /rest/api/3/issue/{key}/worklog/{id}`
- `GET /__mock/state` (authenticated inspection helper, not part of Jira API)

Environment overrides: `MOCK_JIRA_EMAIL`, `MOCK_JIRA_API_TOKEN`, `MOCK_JIRA_BASE_URL`, `MOCK_JIRA_TIME_TRACKING=false`, `MOCK_JIRA_DENY_WORK=true`, `MOCK_JIRA_DELAY_POST_MS`.

The in-process test helper (`startMockJira`) additionally supports `delayPostMs`, `delayPutMs`, `rateLimitNextPost`, `serverErrorNextPost`, `denyWork`, `denyBrowse`, and custom issues for automated tests.

## Mock limitations

- It does not implement OAuth, full Jira permissions administration, custom fields, issue creation/transitions, worklog deletion, attachments, or all REST v3 endpoints.
- It is single-user, in-memory, and loses state on container restart (no volume).
- It intentionally supports `adjustEstimate=leave` and the other documented options only approximately.
- It is not a substitute for a real Jira Cloud sandbox test before production use.
