# Local readiness review

Reviewed on 2026-10-03. This review targets the local app and local D1 only. No Cloudflare resources were created and no code or personal data was uploaded.

## Changes from the review

- Snapshot, catalog and transaction response validation preserves stored names, details, descriptions and notes verbatim after a backup restore and reload. New form writes still trim surrounding whitespace.
- Full snapshot reads remain a consistent three-statement batch. SQLite returns ordered JSON groups of 32 rows, reducing Worker conversion overhead while bounding each serialized value. Opening balances, dates, archival, transaction ordering and allocation ordering are preserved.
- Backup export uses the constrained database snapshot directly. It checks application row/byte bounds without repeating migration and restore validation. Uploaded backups still receive complete validation before any replacement.
- Restore review fetches counts and revision with one SQL statement. Normal replacement reads revision metadata only; receipt retries still read their snapshot and metadata together. The write-time revision guard and atomic batch remain intact.
- `npm run check` includes offline Worker packaging. `check:worker` always uses Wrangler's `--dry-run` and minification; it requires built `dist` assets and performs no deployment.

## Verification

All 96 tests passed: 52 frontend tests and 44 Workers/D1 tests. Types, lint, formatting and the frontend build passed. Offline packaging produced a 133.95 KiB gzipped Worker with the local D1 binding and 32 frontend assets.

The full checks cover frontend/server types, lint, formatting, frontend interaction and persistence tests, real Workers/D1 integration tests, Vite assets and Worker packaging. Regression coverage includes restored text after reload and over 2 MiB of escaped notes spread across bounded read groups. Existing tests cover all transaction types, balances/reports, migrations, settings, opening corrections, archive trees, failures/rollback, stale restore review and receipt retries.

The personal migration parity check is read-only and compares canonical fingerprints of every record with the preserved initial input. Browser checks exercise overview/reports, transaction filters, settings, dialog cancellation and reload without saving personal-ledger changes.

The final read-only check matched all 13 accounts, 12 people, 11 categories, 737 transactions (74 splits) and 1,553 allocations to the original migration. All five migrations were present. SQLite integrity returned `ok`, foreign-key violations were zero, and there were no unposted entries or unbalanced journals. HTTP snapshot/backup parity, SPA/API routing and an asset scan passed; no personal transaction IDs appeared in packaged JavaScript, CSS or HTML. No restore was run against the personal ledger.

Repeat local verification:

```bash
npm run check
npm run db:verify:local # initial migration parity only; expected to fail after legitimate edits
```

Tests use synthetic databases. Never restore a test backup into the personal database for verification.

## Remaining production verification

The application is implemented and locally verified. Production is not configured or certified by this review. `wrangler.jsonc` still names the local placeholder D1 database. Authentication remains v2 as agreed.

Local CPU profiles identified conversion and repeated validation work; the changes above remove those hotspots. Development profiling includes runtime/debugger effects and cannot prove production CPU usage. [Workers Free allows 10 ms CPU per HTTP request](https://developers.cloudflare.com/workers/platform/limits/#cpu-time). Large backup validation/restores remain the main performance uncertainty, especially near the application's 8 MiB ceiling. The maximum application size is not a guaranteed free-tier workload.

Before production use, a separately authorized step must configure the actual database, prepare the personal migration, and verify representative read/write/backup/restore requests against Cloudflare CPU and D1 row quotas. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) include 50 queries per Free request; replacement stays within that structural allowance. Offline packaging does not validate remote resources, daily quota headroom or deployed behavior.
