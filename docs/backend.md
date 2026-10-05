# Backend implementation

The backend is being built in separate increments. **The local D1 database, Hono API, frontend persistence, and ledger settings are implemented.** Manual full backup/restore is implemented. Passcode protection and 90-day browser sessions are deferred to v2. Nothing is deployed; local development requires no Cloudflare account.

## Agreed stack and scope

- Keep React/Vite/Tailwind/TanStack Router.
- TypeScript/Hono on one Cloudflare Worker, serving the frontend and `/api` under the same origin.
- D1 with Drizzle ORM, SQL migrations, shared Zod validation, and Wrangler.
- One user, INR, India time, date-only transactions.
- Passcode authentication and 90-day browser sessions are deferred to v2. Version 1 has no application login or access protection.
- Persistent transactions including hard deletion, reports, account/person/category settings, archiving, opening-balance corrections, and manual full JSON backup/restore.
- Imports/review workflow, edit history, recoverable deletion, and scheduled backups are deferred to v2. Recurring entries and attachments are outside this version's scope.
- Deployment waits until the app is complete. There are no deployment scripts or remote resource identifiers yet.

Official Cloudflare skills used: `cloudflare`, `wrangler`, and `workers-best-practices` from [cloudflare/skills](https://github.com/cloudflare/skills).

## Local database

Use the supported Node version from `.nvmrc` (22.13+ in the 22.x line), or Node 24+. Install dependencies with `npm ci`.

```bash
npm run db:setup:local   # apply migrations, then bootstrap the existing ledger
npm run dev:api         # local app and API, after building frontend assets
npm run test:db         # database and API integration tests inside the Workers runtime
npm run db:verify:local # compare the original migration source with D1, before edits
npm run worker:types    # regenerate binding/runtime declarations after config changes
npm run check           # frontend + server types, lint, formatting, tests, frontend build
```

The database lives in `.wrangler/state/v3/d1`, ignored by Git. The seed script uses the same local Miniflare database identity and directory as Wrangler. `wrangler.jsonc` contains an explicit local placeholder UUID; it is not a Cloudflare resource. All migration scripts explicitly use `--local`. The seed script cannot operate against a remote D1 binding.

`private/initial-ledger.json` is the preserved migration source, ignored by version control. No application code imports this file. `db:setup:local` is first-install tooling and is safe to repeat only on the unchanged seed. After making ledger changes, run `db:migrate:local` alone. The bootstrap refuses a different source snapshot, a database changed since seeding, or an already populated database without its bootstrap marker. It does not erase or overwrite existing records. Bootstrap validates the full source before writing, inserts everything in one local D1 transaction, and compares the loaded snapshot's SHA-256 fingerprint with the source afterward.

The bootstrap is offline tooling, **not an HTTP import handler**. Its complete-dataset batch exceeds the Workers Free per-request query allowance, so it must not be called from a deployed Worker. Production data migration will be prepared separately before deployment. Normal database snapshot reads use three statements in one D1 batch. SQLite packs ordered groups of 32 rows into JSON to reduce per-cell conversion work in the Worker; bounded groups also keep escaped text below D1's per-string limit. Reads preserve stored text verbatim; new form writes are trimmed.

## Schema and invariants

`server/db/schema.ts` defines:

| Table           | Role                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `ledgers`       | Assets, people, expense/income categories, nested parents, opening amounts/dates, archive flags and display ordering |
| `transactions`  | Entry metadata and source/destination display hints; no duplicate monetary totals                                    |
| `journal_lines` | Ordered debit/credit allocations in integer paise, with ledger and transaction foreign keys                          |
| `bootstrap`     | One source fingerprint marking the installation's initial data migration                                             |

Money is validated at the legacy rupee-to-paise boundary without silent rounding. A journal allocation supports up to ₹90 billion and an entry up to 100 allocations. Each line has exactly one positive side; ledger IDs are unique within an entry. Opening balances can be negative. Transaction/opening dates must be valid `YYYY-MM-DD` calendar dates. Transaction totals and categories are derived from journal lines.

Posting is the last statement in an atomic D1 batch. Database triggers verify exact debit/credit balance, category direction, contiguous allocation order, display account references, and the shape of simple or split entries. Snapshot reads include posted entries only. Editing uses an atomic unpost/change/repost batch, which restores the original entry if any statement fails. Posted lines cannot be changed directly. Hard deletion cascades from the transaction to its lines, while referenced ledgers cannot be deleted.

Category parents must exist, have the same income/expense kind, and cannot create cycles. Ledger IDs/kinds are immutable; names, archive flags, and opening balances can be changed without rewriting journal history. Archived ledgers remain in snapshots, balances and historical reports. Accounts and people can only be archived when their opening balance plus all saved transaction allocations is zero. Archived accounts and people are hidden from Accounts & people; their historical transactions remain unchanged. New allocations reject archived ledgers or parent categories with children; historical edits can retain their original references. Category helpers resolve all nesting levels, and reports include direct allocations on parents.

Account/person updates change names, details, account types and signed opening amounts/dates. IDs remain fixed and journal lines are untouched. The API checks the earliest posted activity; SQL triggers prevent opening dates moving past recorded transactions and prevent posting earlier transactions. Settings updates return the catalog in the same atomic D1 batch as the write, without loading the transaction history.

Archiving a category uses a recursive CTE to update the entire subtree in one statement. Restore is individual and requires active ancestors. This keeps child restoration deliberate. Category mutations reject duplicate sibling names, wrong-kind parents, cycles and archived parents; existing category kinds cannot change.

## Migration and verification

`0000_ledger.sql` was generated from the Drizzle schema. `0001_ledger_integrity.sql` is a custom migration for financial/hierarchy triggers. `0002_ledger_settings.sql` protects opening dates against recorded activity and rejects active categories under archived parents. `0003_ledger_restore.sql` adds revision/restore receipt metadata and `0004_restore_revision.sql` initializes it and tracks all ledger, entry and journal changes. Drizzle metadata tracks all migrations; Wrangler applies their SQL and records progress in `d1_migrations`.

```bash
npm run db:generate                                  # generate future table/index/constraint changes
npm run db:generate -- --custom --name descriptive   # scaffold future custom trigger migrations
npm run db:migrate:local                             # apply locally
```

Add a new migration for future changes rather than editing an applied migration. Custom triggers are maintained in SQL and are not inferred by Drizzle's schema generator.

The original local migration was verified with all **13 accounts, 12 people, 11 categories, 737 transactions (74 splits), 1,553 allocations, and 18 nonzero opening balances**. `db:verify:local` compares every current D1 record to that private initial source by canonical SHA-256 fingerprint and intentionally fails after legitimate ledger edits.

Automated tests use synthetic data so CI never needs personal records. They compare loaded records, balances, net worth, cash flow, and category totals, and exercise invalid inserts/edits, rollback, deletion, foreign keys, fractional paise, dates, allocation shapes, hierarchy, archival, and bootstrap rerun protection. API tests cover all four transaction types, reloads, duplicate retries, source preservation, malformed requests, body limits, cross-origin rejection, new ledgers, and failed posting. Frontend tests cover loading/retry and save/delete failures with preserved drafts.

## Local API and frontend

| Endpoint                       | Behavior                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| `GET /api/snapshot`            | Consistent ledgers and posted entries; `Cache-Control: no-store`                           |
| `POST /api/transactions`       | Validated journal entry; repeated identical creates with a stable client ID are idempotent |
| `PUT /api/transactions/:id`    | Atomic replacement; preserves the original manual/import source                            |
| `DELETE /api/transactions/:id` | Permanent deletion with cascading allocations; repeated deletion is safe                   |
| `POST /api/accounts`           | Persist a new asset account and opening balance                                            |
| `POST /api/people`             | Persist a new person ledger                                                                |
| `PUT /api/accounts/:id`        | Edit account metadata and opening balance/date; return confirmed catalog                   |
| `PUT /api/people/:id`          | Edit person name and opening balance/date; return confirmed catalog                        |
| `POST /api/categories`         | Create an income/expense category with an optional parent; stable-ID retries are safe      |
| `PUT /api/categories/:id`      | Rename or reparent an existing category; immutable ID/kind                                 |
| `PUT /api/ledgers/:id/archive` | Archive/restore a ledger; archiving category parents includes their descendants            |

The frontend sends journal allocations and metadata. Totals/categories are derived on the server; callers cannot mark a new entry as an import. Shared Zod validation rejects unknown properties, invalid dates, money beyond exact paise, and mismatched allocation counts. All writes use prepared statements or Drizzle bindings. Requests are limited to 64 KiB before JSON parsing. Cross-origin browser writes are rejected; this is not authentication. Version 1 has no access protection.

The app waits for confirmed writes before updating local state or closing forms. A failed save retains the draft and shows an inline error. Transaction deletion has a confirmation step. The initial load has loading/error/retry states and never falls back to a personal or demo seed. Ordinary network requests time out after 15 seconds; an uncertain create can be retried with the same ID. Reports derive their date range from the ledger; date controls use India time.

`wrangler.jsonc` routes `/api` and `/api/*` to the Worker before assets, while application URLs fall back to the SPA. Vite forwards local API calls to port 8787. The configuration uses only the local database placeholder. Worker logs/traces are sampled, and application error logs omit request bodies and financial details. Binding types are generated with Wrangler.

Relevant references: [Worker asset routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/), [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch), [Hono request body limits](https://hono.dev/docs/middleware/builtin/body-limit), and [Zod schemas](https://zod.dev/api).

## Manual full backup/restore

| Endpoint                   | Behavior                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/backup`          | Latest consistent database snapshot in a version 1 JSON attachment                                                                   |
| `POST /api/backup/preview` | Complete backup validation plus current/incoming counts and current revision; no writes                                              |
| `POST /api/backup/restore` | Validate again, require `confirm: "REPLACE"`, expected revision and stable UUID; atomically replace and return the restored snapshot |

`shared/backup.ts` defines the versioned INR/India envelope and accepts the earlier app JSON export format. `shared/snapshot.ts` contains the shared journal/reference checks; the original database snapshot module re-exports it for existing offline tooling. Backups preserve stored text without the write contracts' trimming. Unknown versions/fields, bad IDs, missing references, cycles, category direction, invalid dates, opening-date conflicts, fractional paise, duplicate allocations and unbalanced entries are rejected before writes. Archived history is restored faithfully.

A review reads current counts and the revision in one SQL statement. Restore reads only revision/receipt metadata before replacement; an already applied retry reads the full snapshot and receipt together. Its first write sets an invalid revision if the expected revision no longer matches; the SQL check constraint aborts the entire batch before deletion. After detaching category parents (the self-reference is `RESTRICT`), bound JSON table-valued inserts add ledgers in topological order while preserving display order, then headers and allocations. Posting triggers validate every entry before a restore receipt and bootstrap marker are updated. Nothing commits partially. The receipt makes an uncertain response retry idempotent while refusing replay after later edits.

Restore statements bind JSON chunks of at most 512 KiB each, below D1's 2 MB string limit, and use one bound value per bulk insert. Fixed SQL is below 100 KB; only bound data comes from files. A maximum of 40 write statements leaves room for revision reads and a failure check within D1 Free's 50-query allowance. File and row bounds are checked before replacement: 8 MiB, 2,000 records per ledger group, 20,000 entries and 100,000 allocations. HTTP body limits remain 64 KiB for ordinary writes; preview/restore allow 8 MiB plus 1 KiB for the request envelope. Backup/restore network timeout is 45 seconds; ordinary requests stay at 15 seconds.

The UI reviews counts, offers a current-backup download, requires an acknowledgement and typed confirmation, preserves failed attempts and only replaces its state after a confirmed response. Re-review fetches the latest revision and resets confirmation. No backup file is stored in a new cloud service. Tests cover round trips, preserved text/history, invalid files, late failure rollback, stale review races, safe retries, an empty ledger and a 1,500-entry synthetic restore. Local runtime tests do not establish production CPU or daily quota headroom; those remain part of readiness validation before an authorized deployment. See [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [atomic batch behavior](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch), and [SQLite JSON table functions](https://www.sqlite.org/json1.html#jeach).

## Next increments

The local readiness review is recorded in [readiness.md](readiness.md). Production configuration, data migration and free-tier CPU/quota verification belong to the next, separately authorized deployment preparation step. Nothing has been deployed.

Public Sheets CSV sync and manual Inbox review are now implemented; see [Inbox setup](inbox.md). Other import sources and authentication remain v2. Nothing in this increment creates a cloud resource or deploys the application.

Categories may be flat or have optional subcategories. Only leaf categories accept new allocations. A category already used by journal entries cannot become a parent; create an unused group instead. Settings displays the hierarchy, and transaction dropdowns show each selectable category path once without redundant kind headings. Migration 0008 removes only the verified unused generic initial-import roots and preserves all transaction allocations.
