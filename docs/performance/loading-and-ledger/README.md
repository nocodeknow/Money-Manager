# Loading and ledger performance comparison

Measured on 2026-11-16 against the same synthetic data and benchmark code, before and after the implementation. The app source before the change is `28cdf8e`; commit `baae646` adds the frozen benchmark harnesses without changing application behavior. Implementation: `562be66`.

## Results

Primary run: 10,000 transactions, 20,000 journal lines, two ledgers, no checkpoints. Times are the median of 20 warm, sequential samples per operation. Lower is better. Changes below are `(after / before - 1) × 100`.

| Operation                       | Before median | After median | Change | Before p95 | After p95 |
| ------------------------------- | ------------: | -----------: | -----: | ---------: | --------: |
| Full snapshot read and assembly |     170.78 ms |    116.56 ms | −31.7% |  196.69 ms | 133.62 ms |
| Create transaction              |       3.61 ms |      2.05 ms | −43.2% |    4.34 ms |   3.27 ms |
| Edit transaction                |       4.38 ms |      2.06 ms | −53.0% |    4.72 ms |   2.41 ms |
| Delete transaction              |       1.92 ms |      0.70 ms | −63.5% |    2.33 ms |   1.12 ms |

The raw JSON files are authoritative for every value, including p95. See [before](before.json) and [after](after.json).

| JavaScript static import graph       |   Before gzip |    After gzip | Change |
| ------------------------------------ | ------------: | ------------: | -----: |
| Initial entry and its static imports | 193,040 bytes | 103,257 bytes | −46.5% |
| Sign-in entry and its static imports | 193,040 bytes | 103,257 bytes | −46.5% |
| Complete owner overview graph        | 203,545 bytes | 201,624 bytes |  −0.9% |

These byte counts include shared chunks once; moving code to another eager chunk cannot produce a false saving. They exclude fonts, images, CSS, and any speculative preloads. They measure built files, not elapsed browser loading time. Raw manifests: [before](before-bundle.json), [after](after-bundle.json).

![Before and after performance comparison](comparison.png)

### Checkpoint-history sensitivity

A second fixture adds 500 invalidated checkpoints, with no active checkpoints. The financial dataset and benchmark code are unchanged.

| Operation          | Before median | After median | Change |
| ------------------ | ------------: | -----------: | -----: |
| Create transaction |       5.45 ms |      1.91 ms | −65.0% |
| Edit transaction   |       6.11 ms |      2.52 ms | −58.8% |
| Delete transaction |       3.27 ms |      0.74 ms | −77.4% |

Normal transaction writes use **two database batch calls instead of three** in both fixtures. The final financial write remains one atomic batch. Raw results: [before](before-checkpoints.json), [after](after-checkpoints.json).

### Unchanged operations and variability

All measured operations are reported, including those that did not improve. The patch does not change the serializer, response validation, or account-statement algorithm.

| Control operation, primary run       | Before median | After median | Change |
| ------------------------------------ | ------------: | -----------: | -----: |
| JSON serialization                   |      18.46 ms |     20.58 ms | +11.5% |
| JSON parsing and response validation |     175.79 ms |    174.68 ms |  −0.6% |
| Account statement calculation        |       2.74 ms |      3.07 ms | +12.0% |

Two additional process pairs alternated the original and modified app versions, using the same frozen harness. Each process starts with a fresh database. Across all three pairs, snapshot reads improved 31.7–35.9%, creates 37.2–59.5%, edits 32.8–55.0%, and deletes 57.1–64.7%. The unchanged controls varied in both directions; no improvement is claimed for them. These repetitions show the observed read/write benefit is repeatable on this host, while also exposing host/runtime variation. They are not a statistical confidence interval.

| Trial | Snapshot before → after | Create before → after | Edit before → after | Delete before → after |
| ----- | ----------------------- | --------------------- | ------------------- | --------------------- |
| 1     | 170.78 → 116.56 ms      | 3.61 → 2.05 ms        | 4.38 → 2.06 ms      | 1.92 → 0.70 ms        |
| 2     | 194.28 → 124.54 ms      | 4.72 → 1.91 ms        | 4.87 → 2.19 ms      | 2.01 → 0.71 ms        |
| 3     | 197.71 → 129.11 ms      | 4.38 → 2.75 ms        | 5.06 → 3.40 ms      | 2.38 → 1.02 ms        |

Raw repetitions: [before 2](before-repeat-2.json), [after 2](after-repeat-2.json), [before 3](before-repeat-3.json), [after 3](after-repeat-3.json).

## What changed

- Snapshot transport groups use temporary rowid buckets instead of globally ordered SQL window positions. Headers and allocations are ordered after decoding. Rowids never become application identifiers or persisted ordering. The complete response stays consistent in one database batch.
- Transaction save/delete preflight reads now include active checkpoints and ledger revision in the same snapshot batch. Invalidated checkpoint history is omitted from that internal preflight. The public checkpoint history stays complete. Existing revision guards protect the final commit against concurrent ledger/checkpoint edits.
- Local SQLite reuses up to 128 prepared SQL statements per connection. Every execution supplies its own bound values. D1 bindings do not use this local statement cache. Financial records and API responses are not cached.
- Owner routing, the client portal, and agent consent load when those paths are needed. Sign-in imports its existing UI components directly. Invitation tokens are still removed from the address bar immediately, including while the portal module loads.
- Formatting checks skip vendored skill files and generated Drizzle schema metadata, preserving upstream skill hashes. The root instructions received whitespace-only formatting.

## Method and reproduction

Both sides use Node **24.22.3**, the same dependencies, a fresh temporary disk SQLite database, WAL, and `synchronous=FULL`. Each operation gets three warmups and 20 measured samples. Seeding, delete setup, module initialization, and migrations are outside the measured intervals. Reads run before the write workloads. The initial history is empty and remains below its retention cap in this workload.

The benchmark source hash, fixture metadata, Node version, snapshot SHA-256, and snapshot byte counts match between each before/after pair. The full snapshot is **3,149,133 bytes JSON / 62,689 bytes local gzip** on both versions. This rules out gaining speed by omitting financial records or allocations. Repetitions use isolated copies of the original source at `baae646`; the implementation is measured at `562be66`.

From either revision on Node 24:

```bash
node --import tsx scripts/benchmark-performance.ts 10000
node --import tsx scripts/benchmark-performance.ts 10000 500
npm run build:assets -- --manifest
node --import tsx scripts/benchmark-bundle.ts
```

The benchmark never loads `.env` or accepts an existing database path. It creates and removes its own synthetic database. No production data was used. On this machine, Node 24 was selected with `npx --yes --package=node@24 -- node ...`; the complete repository check used `npx --yes --package=node@24 -c 'npm run check'`.

The JSON query-plan fields in the frozen harness describe the original underlying join/order and history-retention statements as diagnostic context. They do not describe the new packed snapshot SQL and are not used to claim its improvement; the timed `loadSnapshot()` operation measures the actual implementation on each side.

## Validation and desktop evidence

The full `npm run check` passed: frontend/server/cloud TypeScript, ESLint, formatting, **224 frontend tests, 127 Node/SQLite tests, 41 Cloudflare/D1 tests**, and the production build. Coverage includes 100-line splits spanning transport groups, deletion and rowid compaction, Unicode transaction ordering, isolated SQL bindings, schema rebuilds, and checkpoint changes between preflight and commit. Existing tests cover retries, undo, rollback, backups, auth, and D1 behavior.

The following production-build captures use the same repository fixture through a local mock read API, at 1440×1000 with motion disabled. They verify desktop rendering, not performance timing. The before and after PNGs are byte-identical (SHA-256 `0e46b9ff58887eb6e667b27ef852be1c6d55bd1c1df4d486ac25cb8eeed7e037`), so there is no visible steady-state layout change to highlight. The chart above highlights the performance changes.

| Before                                         | After                                        |
| ---------------------------------------------- | -------------------------------------------- |
| ![Before desktop overview](before-desktop.png) | ![After desktop overview](after-desktop.png) |

## Limits and follow-up

These are local component timings. They exclude HTTP/authentication, production D1 network latency, concurrent-user contention, and browser CPU/rendering. The dataset has few ledgers and highly repetitive text; its gzip ratio is not representative of every installation. Twenty samples per trial provide a smoke benchmark, not a production tail-latency estimate. Existing sampled Worker traces should validate production behavior.

The full transaction history still downloads during startup, and the session-to-snapshot dependency remains. The owner code now has a lazy chunk boundary; the nearly unchanged total owner overview bytes must not be described as a 46.5% reduction in authenticated page load time. Browser/network traces are needed to assess that extra request boundary and end-to-end cold-load behavior. Pagination and smaller server-derived overview responses remain follow-up work requiring accurate full-ledger balances and report/backup contracts. LCP, INP, and CLS were not measured.
