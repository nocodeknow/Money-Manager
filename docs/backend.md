# Backend implementation

The live app uses React/Vite with a TypeScript Hono API on Cloudflare Workers and D1. See [cloud hosting](cloudflare.md). The Node.js/SQLite backend described below supports local development, tests and recovery; see [local development](deployment.md).

## Runtime and setup

Use Node 24 LTS for a new host. Node 22.13+ is also supported; CI uses Node 22. SQLite comes from `node:sqlite`, so there is no separate database service or native npm database addon. Older Node releases may print an experimental SQLite warning.

```bash
npm ci
npm run build
npm start                 # frontend + API on port 46381
npm run dev:api           # API for hot-reload development
npm run dev               # Vite frontend, in another terminal
npm run check             # types, lint, formatting, frontend + SQLite/API tests, build
npm run db:migrate:local   # initialize a new empty database / apply SQL migrations
npm run db:generate        # generate future schema migrations
npm run db:backup          # verified full SQLite backup
```

The default local database is `data/ledger.sqlite`, ignored by Git. Production financial records live in D1; preserve the original local database for recovery. Environment variables in `.env` configure host, port, database path, backup directory and the optional Sheets source. Tests use isolated in-memory databases and synthetic fixtures. Development should use a separate database from daily use. Never run seed/reset commands against the active ledger.

`scripts/seed-local.ts` remains offline, first-install tooling requiring the private initial source. It refuses a different source fingerprint, a database edited since seeding, or an already populated unmarked database. `db:verify:local` compares against that initial source and intentionally fails after legitimate edits. Full-database import uses `npm run db:import -- /path/source.sqlite`, refuses an existing destination and preserves migration and Inbox history.

## Database access and migrations

`server/db/sqlite.ts` owns a single synchronous SQLite connection, enables foreign keys, WAL journaling, FULL synchronization and a busy timeout. Prepared parameters bind all user values. Atomic batches run synchronously inside `BEGIN IMMEDIATE`/commit/rollback, preventing asynchronous request interleaving during a batch. Drizzle's SQLite query interface compiles and maps schema queries through the same connection; its batches use the same transaction boundary.

`server/db/schema.ts` defines ledgers, transactions, journal lines, bootstrap markers, revision/restore receipts and Inbox state. SQL migrations preserve all existing financial and hierarchy triggers. `schema_migrations` records names, SHA-256 checksums and timestamps. Migrations run atomically, are applied once and reject changes to already applied files. Add a new migration instead of editing an applied one.

Snapshot reads use an atomic three-statement batch. SQLite returns ordered JSON groups of 32 rows to keep conversion work and intermediate memory bounded. Reads preserve stored text; new form values are trimmed.

## Ledger invariants

- One user, INR, India time and date-only transactions. API/storage dates use ISO; displayed dates use DD-MM-YYYY.
- Journal lines store integer paise. Money conversion rejects fractional paise without rounding. Each line has exactly one positive side; ledger IDs are unique within an entry. An allocation supports up to ₹90 billion and an entry up to 100 allocations.
- Posting is the final statement in an atomic batch. SQL triggers enforce balanced debit/credit totals, category direction, allocation order, display references and simple/split shape. Only posted entries appear in snapshots.
- Editing atomically unposts, changes and reposts. Any failure restores the original entry. Posted lines cannot change directly. Deletion cascades from transactions to lines; referenced ledgers cannot be deleted.
- Ledger IDs/kinds are immutable. Category parents must exist, share the same kind and remain acyclic. New allocations reject archived ledgers or categories with children; historical edits retain valid original references. Reports include historical allocations on parents.
- Account/person opening balances may be negative. Opening dates cannot move past existing activity; entries cannot predate the opening date. Accounts/people can be archived only with zero balance. Archived records remain in history and reports.
- Category archival updates a subtree in one statement. Restoration is individual and requires active ancestors. Parent grouping rules and category deletion preserve recorded allocations.

## HTTP and persistence

The Node host serves built Vite files and SPA routes, with `/api` routed first. Unknown API routes return JSON 404 and never fall back to the UI. Vite proxies `/api` to port 46381 during development. API responses have `Cache-Control: no-store`; application errors omit financial text from logs.

API routes cover snapshots, transaction creation/update/deletion, account/person/category settings, archival/deletion, full ledger JSON backup/review/restore and manual Sheets Inbox sync/review. Creates use stable IDs for safe retries. All writes validate shared Zod contracts. Ordinary request bodies are limited to 64 KiB; backup review/restore allow 8 MiB plus envelope overhead. Cross-origin browser writes are rejected. These checks are not authentication; the current host is for a trusted home network.

The frontend changes saved state only after confirmed writes. Failed saves retain drafts. Initial loading has retry/error states and never substitutes a demo or personal seed. Ordinary network requests time out after 15 seconds and backups after 45 seconds. Transaction deletion requires confirmation.

## Backup and restore

Automatic full SQLite backups run at startup and every 24 hours while the server is running, keeping 30 snapshots. `VACUUM INTO` provides a consistent copy of live committed data. Integrity and foreign-key checks verify every backup. Use a separate disk or off-host copy for disaster recovery.

Manual ledger JSON restore validates complete records, references, money and dates before writing. Review returns current counts/revision. Replacement requires acknowledgement and typed confirmation; an atomic revision guard prevents stale review races. A restore receipt makes retries safe after an uncertain response and refuses replay over subsequent edits. Bulk inserts use bounded bound JSON chunks. Any late trigger failure rolls back the entire replacement. Restoring clears pending Inbox hints and retains existing sync receipts.

File and row limits remain 8 MiB, 2,000 records per ledger group, 20,000 entries and 100,000 allocations. Full SQLite backups include pending Inbox and migration history; ledger JSON does not. See [Inbox setup](inbox.md) for agent delivery and review.

## Verification

Frontend interaction tests and SQLite/API tests cover migrations, all transaction types, balanced posting, rollback, settings, date boundaries, category cycles, archival, exact money, safe retries, full restore round trips, concurrency guards, Inbox review and CSV imports. Hosting tests exercise real Node HTTP serving, SPA/API routing and live WAL backups. Private ledger migration additionally compares canonical fingerprints before switching databases.
