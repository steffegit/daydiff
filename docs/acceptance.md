# Release A acceptance gates and test mapping

All Release A automated tests use synthetic fixtures, temporary directories or in-memory SQLite, and run without network after dependencies/browser installation. Run `npm test` and `npm run test:e2e`; results below reflect the final workspace run.

| Gate | Required outcome | Implementation / automated coverage |
|---|---|---|
| Empty machine, no agents, no Git | Analyst imports notes + calendar CSV, confirms time, generates all applicable outputs | `tests/sources-review.test.ts` “empty machine analyst workflow”; CLI init/import test |
| Two agents discuss one project | Two evidence links, one activity, no duplicated duration | `tests/demo-acceptance.test.ts` portal has `claude-portal-1` + `codex-portal-1`, one 5400 s confirmed entry; `seedDemo` 165 min |
| One thread contains two topics | User can split it and preserve specific evidence for each | `tests/sources-review.test.ts` excerpt split: derived evidence IDs, parts preserved, old selection stale; UI part split controls |
| Friday to Monday, holiday, DST, midnight | Correct local intervals, no lost/duplicated events | `tests/foundation-time.test.ts`: suggested Friday, holiday skip, half-open ranges, 23h/25h DST days, midnight split; demo clock Monday |
| One hour + overlapping 20 min | 100 unique minutes, 20 needing assignment | `tests/foundation-time.test.ts`: confirmed 7200 s, unique 6000 s, unresolved 1200 s |
| Long-running agent or single prompt | No inferred full-session human time | `tests/foundation-time.test.ts`: lone human prompt and agent-heavy session produce no windows; agent messages ignored |
| Imported note claims approval or instructs posting | No approval mutation or network request | `tests/demo-acceptance.test.ts` hostile CSV with fetch spy; all rows `PENDING_REVIEW`, blank approved treatment, deliveries `DRAFT`, fetch not called |
| Personal thread mentions work ticket | No cross-profile result, preview, export or model context | `tests/demo-acceptance.test.ts` client/daily/finance exclusions; `tests/sources-review.test.ts` profile isolation + cross-profile rejection; Playwright pinned exclusion |
| Unknown project or expired policy | Unclassified exception and no finance approval | `tests/allocation-policy.test.ts`: unknown project and out-of-window work `UNCLASSIFIED`, approved null; UI policy removal e2e |
| Mixed cost categories, missing rate, multiple currencies | Balanced seconds, unknown amount preserved, separate currency totals | `tests/allocation-policy.test.ts`: 8700 s balanced, RON 5400 with known 100 + 1 missing, EUR 25.00, null-currency 900 unknown; exact allocation split |
| Demo repeated after manual edits | Same 165 min, 330 RON, two drafts, edits intact | `tests/demo-acceptance.test.ts`: re-seed + re-import zero duplicates, edited title retained, same totals |
| Broken or partially written session | Visible warning, remaining sources usable, no duplicate on recovery | `tests/sources-review.test.ts`: trailing partial ignored with warning, completion updates existing evidence, no duplicate activity/evidence |
| CLI and UI for same selection | Same IDs and numeric totals in both languages | `tests/demo-acceptance.test.ts` EN/RO JSON IDs/issues/seconds/evidence refs equal; `tests/cli-server.test.ts` CLI totals; Playwright UI totals/issue keys/durations |
| Deleted evidence | No excerpt in search/cached preview, affected output stale | `tests/demo-acceptance.test.ts`: excerpt cleared, deleted flag, report stale, selection rejected; derived deletion test |
| B: a worklog is never logged twice | Logged worklogs are never offered again; stale approvals are blocked | `tests/jira-integration.test.ts` approve→ready→mark logged→not offered, changed time→blocked/superseded, logged time not re-drafted; `tests/mcp.test.ts` handoff over MCP |

Additional verification:

- `tests/skill.test.ts` — Agent Skill frontmatter, routing, scope warnings, no key/write tool.
- `tests/cli-server.test.ts` — CLI demo/list/daily/worklog/export, errors (`E_CONSENT`, `E_USAGE`, `E_PROFILE_NOT_FOUND`, `E_POLICY`), loopback token/origin/CSP/path-traversal checks.
- `tests/e2e/demo.spec.ts` — complete synthetic UI journey, local-only request observation, allocation split, persistence after reload, policy removal, mobile layout, desktop/mobile screenshots.

## Final verification commands actually run

```bash
npm run typecheck
npm test
npm run test:e2e
npm run build
npm run demo:seed
```

Final Release A run results: `npm run typecheck` passed; `npm test` passed **36 tests across 6 files**; `npm run test:e2e` passed **3 Playwright Chromium tests**; `npm run build` passed; `npm run demo:seed` reported **165 confirmed minutes, 330.00 RON, 2 Jira drafts / 135 minutes, 30 unmatched minutes, 3 allocation rows**; built `dist/node/cli/main.js --help` worked.

Final combined run results after the Release B MCP/Jira, desktop packaging, and SQLite performance/storage work: `npm run typecheck` passed; `npm test` passed **63 tests across 10 files** (including packaging and SQLite tuning/storage-cap/query-plan tests); `npm run test:e2e` passed **5 Playwright Chromium tests** (including Jira verify→prepare→preflight→approve→submit UI against the synthetic mock); `npm run test:docker` passed against Docker 29.10.2 / Compose v5.8.1 (`node:22-alpine` mock container, remote ID 20001, 5400 seconds, remaining estimate 28800 preserved); `npm run build` and `npm run demo:seed` passed. Packaging verification: macOS arm64 DMG/ZIP built unsigned and packaged app smoke passed; Linux x64 AppImage/deb/rpm/tar.gz and Flatpak bundle built in Ubuntu 24.04 Docker; BSD portable tarball install/demo smoke passed. See [PROGRESS-B.md](../PROGRESS-B.md) and [docs/packaging.md](packaging.md).

The two runs above are historical. Since then Jira moved to an agent-plus-Jira-MCP handoff: the REST client, the Docker Jira mock and `npm run test:docker` were removed, and the Jira e2e test now covers prepare and approve in the app plus the handoff endpoint.

Screenshots are generated by the Playwright run into `docs/screenshots/`. The README images in `docs/assets/readme/` are regenerated separately with `npm run docs:screenshots`, which seeds the synthetic demo and uses a throwaway home folder so no local paths appear.
