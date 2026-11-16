# Performance review

Implementation follow-up: [before/after benchmarks, changes, and validation](performance/loading-and-ledger/README.md).

Reviewed on 2026-11-16. Scope: desktop React/Vite frontend, Node/SQLite data access, and the Cloudflare Workers/D1 request path. This change installs skills and records a baseline; application behavior is unchanged.

## Project skills

Installed with the skills.sh CLI, targeting Codex without `--global`. `skills list --agent codex --json` confirms `scope: project` for all four. Files live in `.agents/skills/`; `skills-lock.json` records their upstream sources and content hashes. Existing project skills were preserved. These skills have been read for this review and are available for discovery in subsequent turns.

| Skill                                                                                                 | Maintainer | Approximate skills.sh installs | Purpose                                                       |
| ----------------------------------------------------------------------------------------------------- | ---------- | ------------------------------ | ------------------------------------------------------------- |
| [vercel-react-best-practices](https://skills.sh/vercel-labs/agent-skills/vercel-react-best-practices) | Vercel     | 903K                           | Loading waterfalls, bundle size, data fetching, and rendering |
| [web-perf](https://skills.sh/cloudflare/skills/web-perf)                                              | Cloudflare | 129K                           | Browser loading and interaction performance audits            |
| [workers-best-practices](https://skills.sh/cloudflare/skills/workers-best-practices)                  | Cloudflare | 146K                           | Workers request paths and production observability            |
| [cloudflare](https://skills.sh/cloudflare/skills/cloudflare)                                          | Cloudflare | 158K                           | D1 query, indexing, batching, and consistency references      |

Counts are installs reported by skills.sh when checked, rather than download counts or a guarantee of quality. These are the original vendor repositories. The CLI reported Safe/zero Socket alerts for all four, with Snyk Medium Risk for `web-perf` and Low Risk for the others. The installed guidance was inspected before use. No browser/MCP configuration was changed.

Installation commands, from the project root:

```bash
npx --yes skills add vercel-labs/agent-skills --skill vercel-react-best-practices --agent codex --yes
npx --yes skills add cloudflare/skills --skill web-perf workers-best-practices cloudflare --agent codex --yes
```

Postgres and Next.js-specific skills were omitted because this app uses SQLite/D1 and Vite.

## Evidence and limits

`npm run build:assets` passes. The main JavaScript chunk is **605.06 kB minified / 193.04 kB gzip**; CSS is 60.52 kB / 15.29 kB gzip. Vite emits its large-chunk warning. Build sizes are file sizes, not observed transfer sizes or browser timings.

The [benchmark script](../scripts/benchmark-performance.ts) creates and deletes its own temporary disk database, applies the real migrations, and seeds synthetic balanced transactions. It never loads `.env` or opens an existing database. The captured [baseline](performance-baseline.json) uses Node 24.22.3, 10,000 transactions, 20,000 journal lines, and two ledgers, with WAL and `synchronous=FULL`. Each operation gets three warmups and 20 measured sequential samples.

- Loading and assembling the full snapshot: median **161.98 ms**.
- Serializing that snapshot: median **18.42 ms**.
- JSON parsing and response-schema validation: median **167.87 ms** in Node, as a proxy for this computation only.
- Computing one account statement: median **2.87 ms**.
- Creating a transaction through `saveTransaction`: median **3.42 ms**.
- Snapshot payload: **3,149,133 bytes JSON**, or **62,689 bytes with local gzip**. Repeated synthetic data compresses particularly well.

These are warm local component measurements, not end-to-end latency. They exclude HTTP, authentication, production D1 round trips, React rendering, and browser CPU differences. The write fixture starts with empty history and no checkpoints; it does not establish performance with many categories, checkpoints, concurrent writes, or history at its retention cap. Do not add the timings together to claim a measured startup time. Repeated runs vary with machine load.

Chrome performance tracing tools were unavailable. LCP, INP, CLS, cold-load network timing, production cache headers, and production read/write percentiles were not collected. No production financial data was read or modified.

Reproduce on a supported Node 24 runtime:

```bash
node --import tsx scripts/benchmark-performance.ts
```

The optional first argument changes the synthetic transaction count. No package dependencies were added.

## Prioritized findings

### 1. High: startup requires the complete transaction history

[StoreProvider](../src/store.tsx) waits for `loadSnapshot()` before rendering its children. [The snapshot endpoint](../server/index.ts) calls [loadSnapshot](../server/db/repository.ts), whose transaction and journal queries have no page or date bound. The frontend then validates the complete response in [its repository](../src/data/repository.ts). The 25-row transaction display limits rendered rows, not database work or the downloaded history.

The synthetic baseline demonstrates material assembly and validation costs already at 10,000 transactions. These costs grow with retained history even when the screen needs a small recent subset.

Recommended change: introduce a bounded startup response containing catalog data, accurate server-derived overview totals, and recent transactions. Add deterministic cursor pagination for transaction and ledger views. Reuse `FrontendRepository` and `LedgerDatabase` as the boundaries. Preserve explicit full-history access for backups and reports until those paths have appropriate APIs. Never calculate full-ledger balances from a paginated subset.

### 2. Medium: role-specific screens are included eagerly in the main bundle

[App](../src/App.tsx) statically imports `AgentConsent`; [AuthBoundary](../src/providers/auth.tsx) statically imports the client portal and invitation screen. An owner opening the overview loads code for those other paths. The 605 kB entry chunk warrants examining these import boundaries, although its entire size cannot be attributed to those screens.

Recommended change: use the project's existing `React.lazy`/`Suspense` pattern for these conditional screens and examine the resulting import graph and initial route dependencies. [Dialogs](../src/providers/dialogs.tsx) and [routes](../src/router.tsx) already use lazy loading; preserve those implementations. Confirm actual entry-size savings after a build. Avoid splitting files merely to suppress Vite's warning.

### 3. Medium: startup has a session-to-snapshot dependency chain

[AuthBoundary](../src/providers/auth.tsx) waits for `/api/session` before mounting the admin application. That application then mounts `StoreProvider`, which starts `/api/snapshot`. The store gates the page's rendering until that response is processed. This sequential session/snapshot path is visible in code; its production delay has not been measured.

Recommended change: consider a single server-authorized owner bootstrap response containing session information and bounded initial data, while retaining the existing client/owner authorization boundaries. Another narrower option is to preload the initial route code during session resolution. Confirm route loading behavior with a network trace before claiming a specific waterfall reduction. Do not request owner data speculatively for client sessions.

### 4. Medium, needs D1 measurement: saves perform multiple database calls

A normal [saveTransaction](../server/api/ledger.ts) first awaits a batch containing catalog data, the target transaction and its lines, and revision state. [commitHistoryMutation](../server/api/history-storage.ts) then awaits [protectCheckpoint](../server/api/checkpoints.ts), which loads every checkpoint plus revision state, before submitting the atomic financial write batch. Thus the common create path has three sequential database batch calls, excluding authentication and special retry/undo paths. The target transaction queries are already bounded by ID; this is not a full transaction-history read on each save.

Local creation is fast in the tested fixture. Production D1 latency may be dominated by these round trips, but this is unmeasured. Cloudflare documents that [batching reduces round-trip overhead and preserves transaction rollback](https://developers.cloudflare.com/d1/worker-api/d1-database/).

Recommended change: collect existing Worker traces and D1 timings first. Evaluate combining independent preflight reads into one consistent batch and returning only the checkpoint information required for a save. Preserve revision guards, checkpoint confirmation tokens, idempotency, audit history, and the final atomic write. Do not move financial commits into background work.

### 5. Lower: search and balance derivations revisit the full dataset

[TransactionList](../src/features/transactions/transaction-list.tsx) filters and sorts the entire in-memory collection for each changed search term. Search also reconstructs category paths and labels per transaction. Its row display limit does not bound this computation. [Overview](../src/pages/Overview.tsx) calculates current net worth and current balances through separate scans.

Recommended change: after bounding initial data, profile desktop search with representative account/category counts. Reuse stable catalog lookup maps and memoized search text; defer expensive filtering if input is measurably blocked. Share an existing balance calculation where appropriate. The measured single-account statement computation is small in this fixture, so broad memoization is not the first priority.

## Existing strengths and deferred work

- Financial writes already commit in one atomic batch; targeted transaction reads and ledger/date indexes exist.
- Main pages and transaction dialogs are already loaded lazily.
- Workers logs and sampled traces are already enabled in `wrangler.jsonc`.
- Full snapshot reads use one consistent batch and bounded JSON packing. Retain consistency when introducing smaller read APIs.
- The journal-order query uses a temporary sort in the local plan. The recorded plan is for its underlying join/order, not the complete packed snapshot query. Test alternative ordering/indexes against the actual full query before changing schema.
- History retention runs on every financial mutation and its cap query scans history, but history is capped at 1,000 entries. This has no demonstrated significant cost here; do not weaken retention guarantees based on the plan alone.

Start with a bounded bootstrap and measured bundle splitting, then use production traces to decide whether write preflight batching is worth changing. Keep API financial responses private and preserve read-after-write consistency; an unspecified shared cache is not a suitable default optimization.

## Validation

- Production asset build passed, with the large entry-chunk warning and dependency annotation warnings.
- Server TypeScript check passed, including the new benchmark script.
- ESLint passed for the benchmark script; formatting checks passed for the added audit artifacts and skill lockfile.
- The benchmark completed against its disposable database on Node 24.
- Skill CLI inspection confirmed project scope. Application runtime files were not edited.
