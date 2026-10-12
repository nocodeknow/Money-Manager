# Linux hosting readiness

The active runtime is Node.js/Hono with native SQLite. The source database was migrated on 07-10-2026 with matching ledger fingerprints: 751 transactions, 1,585 allocations and 36 ledgers. The original database and private backups remain preserved for recovery.

`npm run check` verifies types, lint, formatting, frontend tests, real SQLite/API tests and the frontend build. Hosting coverage includes Node HTTP routing, same-origin writes, migration checksums and verified live WAL backups. Financial trigger rollback and restore race tests run directly on SQLite.

Current use assumes a trusted home network. The app has no login and should be reachable only from that network. The Linux service starts on demand on the laptop; optional boot mode supports a future always-on mini PC. Backups on the same disk require a separate copy to protect against disk failure.

See [deployment.md](deployment.md) for startup, network access, backups and transferring the host. Historical cloud runtime code is not part of the active stack.
