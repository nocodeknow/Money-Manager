# Cloudflare hosting

The cloud target is Workers Static Assets + a Hono Worker + D1. Local Node/SQLite hosting remains available. Development and tests use synthetic local records; the live Worker uses production D1.

## Current rollout state

Better Auth now runs inside the existing Hono Worker, with Google verification, app-password enrollment, manual email/password sign-in and an exact email allowlist. See [private sign-in](auth.md). The complete local ledger has been imported into production D1 and verified against the final snapshot; production auth migrations are applied. Production is deployed through the GitHub App at `https://money-manager.meegonemad.qzz.io`, with runtime authentication configured. Anonymous ledger access is denied and both database bindings are verified. The owner confirmed the signed-in real ledger on 13 November 2026; production cutover is complete. See the [cutover checklist and outstanding backup task](operations.md).

The live database is `money-manager-production`, created with an APAC location hint. A hint is not a guaranteed country or data-residency restriction. The full import/export rehearsal and production cutover matched every original application table hash after offline restore. Staging has been retired in favor of local testing and direct deployment from `main`.

## Development and checks

Normal deployments now use [GitHub delivery](github.md). The local deploy commands below are operational recovery commands; do not run a second automatic deployment pipeline.

Use Node 22.13+ or Node 24 LTS. Wrangler and the Workers Vitest plugin are pinned in `package-lock.json`.

```bash
npm ci
npm run cloud:types
npm run typecheck
npm run test:db
npm run test:cloud
npm run test:frontend -- --maxWorkers=2
npm run lint
npm run build
npm run cloud:dry-run
```

`test:cloud` runs inside Workers with local D1 bindings and no remote bindings. It covers SQL migrations, full SQL imports, API responses, agent delivery, transaction rollback, retries, reconciliation protection and ledger restore. It also verifies server-side private access. These tests do not use production data. `npm run check` includes the cloud tests.

`npm ci` generates the ignored `cloudflare-bindings.d.ts` automatically. `cloud:types` uses the empty `.env.cloudflare.example` file so generated types do not depend on laptop-only settings. `cloud:dev` runs a laptop-only simulated Worker at `127.0.0.1:46384`; configure its canonical URL and development credentials before attempting local Google sign-in. Missing auth configuration denies API access. The existing Node/Vite development commands continue to work normally.

## Preserve the complete ledger

The app's JSON backup omits internal history, checkpoints and pending Inbox entries. Use the full database export for the initial cloud migration:

```bash
npm run cloud:export:local
```

This command takes a verified SQLite backup, checks migration checksums, exports schema and every application table, then restores into another local SQLite database and compares table hashes. It never migrates or writes to the live source database. Private files are created under `private/cloudflare/<timestamp>/`:

- `source.sqlite`: consistent original backup, including committed WAL data.
- `verified.sqlite`: restored verification copy.
- `ledger.sql`: full D1 import, created only after verification passes.
- `manifest.json`: per-table row counts and SHA-256 hashes.

Tables and self-referencing ledgers are inserted in dependency order; indexes and triggers are installed after data. This preserves posted entries, revision numbers, history IDs, modification times, checkpoints, receipts and import preferences. Applied migration names are recorded in `d1_migrations` so Wrangler does not replay historic migrations.

The SQL import requires an **empty database**, not one that already had migrations applied. It deliberately uses plain `CREATE TABLE` and refuses to overwrite existing tables. Full SQL exports contain sensitive financial details. Keep them in the ignored private directory and copy backups to a separate protected location.

## Initial migration and recovery reference

1. Follow the [auth setup](auth.md), apply the separate auth migrations, and configure the canonical URL, allowlist and secrets. Missing configuration denies API access. Static app code is public; every financial API requires an approved session.
2. Test locally with synthetic records and the local Workers/D1 test suite. Exercise imports, restore and access denial. Local D1 timings are not production performance measurements.
3. Stop financial edits on the local host. Keep a full backup and produce a fresh verified export. Earlier exports are rehearsal snapshots, not final cutover data.
4. Verify the production binding and confirm its application schema is empty. Import the verified `ledger.sql` with the production command below. Do not apply schema migrations first.
5. Export production back to a private file, restore it into a fresh SQLite database, and compare all application table hashes with the cutover manifest. Verify foreign keys, balances, checkpoints and edit history before allowing edits.
6. Deploy the authenticated production build and enable its protected route. Use the cloud ledger as the sole writable source. Retain the original laptop database as a recovery copy; avoid writing to both databases.

```bash
# Default configuration targets production. Use an actual verified private export path.
npx wrangler d1 execute DB --remote --file private/cloudflare/<timestamp>/ledger.sql

# Normal releases use GitHub main. This command is for operational recovery only.
npm run cloud:deploy:production
```

Apply new forward migrations with `wrangler d1 migrations apply DB --remote` against production. Export a full backup first. Never edit an applied migration. Rehearse changes locally on a restored copy before production. Code rollback does not roll back database changes.

## Imports and secrets

Raw transaction alerts arrive via Gmail Pub/Sub (`/api/ingest/gmail-pubsub`) and the `SMS Companion/` Android app (`/api/ingest/sms`), authenticated with `INGEST_WEBHOOK_SECRET` and staged in `raw_ingest_events`. The Worker filters out obvious OTPs and promos before any AI calls. New `pending` alerts are coalesced for 60 seconds by the `HermesDebouncer` Durable Object (`HERMES_DEBOUNCER`) before sending a Generic V2 HMAC-signed wake-up `POST` (`HERMES_WEBHOOK_URL`, `HERMES_WEBHOOK_SECRET`) to Hermes, which drains `pending` events over `/api/agent/mcp`. A once-a-day check in the Worker's cron (`16:17 UTC`) re-pings Hermes only if any `pending` events remain. See [ADR-0002](adr/adr-0002-hermes-live-classification.md).

Agent delivery is the only import method. Manual JSON upload, Google Sheets sync, and the legacy `INBOX_SHEET_URL` secret have been removed. Do not commit credentials or financial exports.

## Backups and operations

D1 Time Travel is automatic; the Free plan retains seven days. Keep independent SQL exports as well:

```bash
npm run cloud:backup -- production
```

Exports go to `private/backups/cloudflare/` with owner-only permissions, or `MONEY_MANAGER_CLOUD_BACKUPS` if set. Each backup is restored into a separate local SQLite database, checked for integrity and foreign-key violations, and accompanied by a table-hash manifest. The command reports success only after restore verification. It retains the SQL, verified `.sql.sqlite` copy and `.sql.manifest.json` together. Signed download links are kept out of logs.

D1's raw SQL export can place child rows before parent tables exist. The offline verifier temporarily disables foreign keys only in the new verification database, then reenables enforcement and checks every reference. For reimport into D1, regenerate dependency-ordered SQL from the verified SQLite copy with `MONEY_MANAGER_DB=/absolute/path/backup.sql.sqlite npm run cloud:export:local`. Restore into a new empty D1 database and verify before repointing a Worker; do not import a full export on top of an active ledger.

The owner explicitly deferred independent backup storage and scheduling on 12 November 2026; this does not block the agreed cutover. The unresolved task and reminder trigger are recorded in [operations](operations.md). No automatic independent backup schedule is configured. Keep the original local database and migration artifacts as recovery copies, with Cloudflare as the sole writable ledger after access verification.

The Worker schedules hourly edit-history retention and expired auth-record cleanup. Logs avoid request bodies, merchant names, notes and raw database errors; query strings are redacted and traces sampled. Check Worker failures, D1 rows read/written, CPU limits, database size and backup freshness. Free quotas are ceilings, not availability guarantees. Large restore/import CPU costs still need measurement in the deployed authenticated Worker.

## References

- [D1 import/export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- [D1 limits and free recovery retention](https://developers.cloudflare.com/d1/platform/limits/)
- [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [Better Auth in Workers](https://better-auth.com/docs/guides/cloudflare)
- [Workers static asset routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)
