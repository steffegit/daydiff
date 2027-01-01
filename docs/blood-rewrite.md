# Blood native rewrite branch (staged, not complete)

Branch: `blood-rewrite` (baseline commit on `main` preserves the working TypeScript/Electron implementation).

Blood repository: <https://github.com/anomalyco/blood> (v0.0.30 checked, `dev` branch). Blood is **early pre-alpha** with no backward compatibility before 1.0. Its toolchain (`blood 0.0.30`, macOS arm64) was downloaded to a temp directory with SHA-256 verification, and `blood new`, `blood check`, `blood test`, and native `blood build` were verified with a native hello and the kernel below.

## What is actually rewritten in Blood on this branch

`blood-native/` is the first native Blood module, implementing Daydiff's time/allocation hot kernel:

- `Interval { start, end, confirmed, rate_cents_per_hour }`
- `summarize`: confirmed seconds, union of intervals, unresolved overlap, half-up line cost in integer cents
- `build_workload(1_000_000)`: deterministic sorted interval workload
- Blood test: overlapping one-hour windows leave 20 minutes unresolved and cost 24000 cents
- Built native binary: `release/blood/daydiff-blood-benchmark` — Mach-O 64-bit **arm64**, 149 KB

Verified with Blood 0.0.30:

```sh
blood check          # ok
blood test           # 1 executed, 1 passed
blood build -o ../release/blood/daydiff-blood-benchmark
```

## Benchmark: old TypeScript/JS kernel vs native Blood

Reproduce with `npm run benchmark:blood` (7 alternating rounds after warmup, outputs asserted identical):

| Implementation | Min | Median | Max |
|---|---:|---:|---:|
| Native Blood binary (arm64) | 5.33 ms | **5.43 ms** | 5.84 ms |
| Node.js/TypeScript-equivalent kernel | 60.39 ms | **61.43 ms** | 62.20 ms |

**Median speedup: 11.3×** on 1,000,000 sorted intervals doing union + unresolved overlap + half-up allocation cost. Both produce:

```text
confirmed=3600000000 unique=30000063 overlap=3569999937 cost=12000000000
```

Scope caveat: this is a **hot-kernel microbenchmark**, not a full-application benchmark. No full-app performance claim is made because the full app has not been rewritten.

## What is NOT rewritten (remaining work)

This branch does **not** yet rewrite the full application in Blood. Remaining components:

1. SQLite schema/migrations/repository using Blood `bsqlite`/`sql.sqlite` (note: `bsqlite` writer currently refuses auto-vacuum and some SQL features; schema/migrations would need adaptation).
2. Sources/parsers (Markdown, CSV, Claude/Codex JSONL, Git), redaction, import grouping, evidence resolution.
3. Review service/actions, selections, revisions, undo, reports/localization, allocation policy and CSV.
4. MCP server using Blood `pkg/mcp` and Jira REST client (`http` + crypto/TLS backend).
5. Native desktop UI using Blood `pkg/ui` (or keep a webview) replacing React/Electron, plus DMG/Windows/Linux/Flatpak/BSD packaging.
6. Full acceptance/e2e suites and performance comparison of the complete application.

## Why this is staged rather than a one-shot rewrite

- Blood is pre-alpha with breaking syntax/API changes between releases; its Windows support is experimental; native desktop packaging for macOS/Windows/Linux is not yet provided by this repository's current pipeline.
- Daydiff is not a small kernel: it includes SQLite migrations, local HTTP/token security, a React review UI, MCP tools, Jira delivery state machine, Docker mock, and cross-platform Electron packaging. Rewriting all of that in Blood without regressions requires a staged migration with parity tests.
- A "1,000-agent swarm" would not safely produce a coherent pre-alpha rewrite; this branch uses a measured, testable first module instead. No fake full-rewrite or fabricated full-app benchmark is claimed.

## Suggested next stages

1. Port pure domain modules (time, allocation, report templates, CSV/JSON) to `blood-native/` and compare each against the existing Vitest fixtures with shared golden vectors.
2. Port SQLite persistence to `bsqlite`/`sql.sqlite` and run the existing acceptance suite against a Blood CLI.
3. Port MCP/Jira using Blood `pkg/mcp` + `pkg/http`; keep the same human-approval state machine.
4. Replace Electron with a native Blood `pkg/ui` shell and add native packaging.
5. Only after parity, benchmark end-to-end CLI/UI/MCP workflows against the TypeScript baseline.
