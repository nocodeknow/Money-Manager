# Money Manager

Production migration status and unresolved operations tasks, including the deferred independent backup setup, are tracked in [operations](docs/operations.md).

A desktop-first, light-theme, INR-only personal finance app for one user. The live app runs on Cloudflare Workers with D1 as the financial database, protected by approved-account Google sign-in and dedicated app passwords.

Production: https://money-manager.meegonemad.qzz.io

The original ledger has been imported and verified in production D1. Development and tests use synthetic local records; there is one live cloud app. See [Cloudflare rollout and recovery](docs/cloudflare.md) and [GitHub delivery](docs/github.md). The owner confirmed the signed-in production records on 13 November 2026; keep the original local database as a recovery artifact.

## Everyday use

Use the production URL above. Sign in with the approved Google account or the dedicated app password. Cloudflare is the sole writable source of truth for live financial records.

## Local development and legacy hosting

The Node.js/Hono + SQLite host is retained for development and recovery. Do not resume live financial edits through the local launcher after cutover. See [Linux hosting](docs/deployment.md) and [backend implementation](docs/backend.md).

Open **Money Manager** from the Linux Applications menu to start the service and open Money Manager in a normal Brave browser tab automatically. Brave can be installed natively or as `com.brave.Browser` via Flatpak; the launcher uses its existing profile. Keep the control window open while using the app; **Close & Stop**, its window close button, or **Stop App** stops the local service. Closing only the Brave tab leaves the service running until you close the control window. A second launcher click keeps the existing control window as the service owner. The current development launcher runs Vite hot reload and the watched API. Launcher dialogs use the Money Manager logo and desktop identity (requires system Python GObject bindings and GTK 4). On this laptop the service also stops at desktop logout.

The database is `data/ledger.sqlite`; the launcher never seeds or resets it. Automatic verified SQLite backups run on startup and every 24 hours while running, retaining 30 snapshots. Configure a backup folder on another disk or copy backups off the laptop. Settings > Backup and restore continues to provide manual ledger JSON backups.

After moving the project or changing the Node installation, reinstall the launcher:

```bash
node scripts/install-local-launchers.mjs --dev
```

For the future mini PC, use the installer's `--boot` mode and enable systemd user lingering as described in [deployment.md](docs/deployment.md).

## Run and develop

Use Node 24 LTS for a new host, or Node 22.13+ (`.nvmrc`). CI uses Node 22.

```bash
npm ci
npm run build
npm start                 # built frontend + API
npm run start:lan         # explicitly listen on the home network
npm run check             # types, lint, formatting, tests and build
npm run db:backup         # verified full SQLite backup
```

Configuration is in `.env`; see `.env.example`. The current laptop has `HOST=0.0.0.0`, port 46381 and the existing Sheets URL. Open `http://127.0.0.1:46381` on the host, or `http://<host-home-network-IP>:46381` on another device. Allow this port only on the trusted home network; do not forward it through the router. There is no login, so reachable devices can access the ledger.

For frontend hot reload, run `npm run dev:api` and `npm run dev` in separate terminals. Vite serves hot reload at `http://127.0.0.1:46382` and forwards API calls to port 46381. `npm run preview` uses `http://127.0.0.1:46383` with the same API proxy. Both frontend servers require their configured port to be free. Use a separate `MONEY_MANAGER_DB` for development. A new installation needs explicit database initialization (`npm run db:migrate:local`) or verified import (`npm run db:import -- /path/backup.sqlite`); startup refuses a missing database. Do not seed the active ledger.

Stack: React 19, Vite, Tailwind CSS v4, TanStack Router, React Hook Form, Zod 4, Hono, Node.js, SQLite, Drizzle, Radix Dialog/Popover and lucide-react. Charts use SVG. Shared date pickers use native date inputs. Routes use browser history; the Node server serves SPA routes and handles `/api` first.

The optional `build:demo` single-file build still requires the API. Open `/components` for the shared component gallery. Filters and report selections use validated URL parameters; sidebar collapse is a browser preference.

## Screens

| Screen            | Features                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| Overview          | Net worth as of a date, monthly flows, account balances, recent entries, owed/owing                              |
| Transactions      | Daybook across all accounts; search/type filters, sorting, create/edit all four types, confirmed deletion        |
| Ledger            | Transactions layout for one selected account/person, with a running balance column                               |
| Reports           | Cash flow, nested category totals, month-end account balances and net worth                                      |
| Accounts & people | Balances, ledger preview and Open Ledger, persistent creation of accounts and people                             |
| Settings          | Persistent ledger management, nested categories, opening corrections, archiving, full JSON backup/restore        |
| Review inbox      | Local JSON import, optional Sheets CSV sync, editable review, expense/income/transfer/split approval and discard |

Press **N** when not typing to open Add transaction.

Ledger reuses the Transactions layout and controls, adding a required single account/person selector and a Running balance column. Open `/ledger` and choose one account or person, or use **Open Ledger** from Accounts & people. Running balances include the selected account's opening balance and all its earlier journal allocations, including split shares; search, sorting and pagination do not change those calculations. Overview and Reports default to the current month. The monthly cash-flow and net-worth charts and the Month by month table in Reports always show all time; summary totals and category breakdowns use the selected period. Explicitly selected months and saved links are preserved. Ledger defaults to ascending dates and the last 15 days. Horizontal All time, 7 Days, 15 Days, 30 Days and Custom buttons sit below search; selecting Custom reveals the shared native date range picker to its right. The opening balance beside these controls includes all entries before the range's first day. The account selector replaces the type picker in Ledger, and its Category / account column lists only the counterpart ledgers. Transactions remains the daybook across all accounts.

## Review inbox

The Inbox imports a local agent JSON file by default. Settings → Import methods lets you switch to the existing Google Sheets connection or turn imports off. Review and approve each entry using the existing transaction form; imported references are temporary hints, and descriptions are optional. See [setup and sync behavior](docs/inbox.md).

## Finance model

Settings → General → Appearance offers separate Theme and Background choices. Backgrounds include Plain and Teal geometry, with live previews. Theme, background and background opacity are saved in this browser and sync across tabs. The live opacity slider ranges from 0% (hidden) to 100% (full colour), with Reset returning to 18%. The geometric pattern works with every theme, with a subtle tint behind content for readability.

Every transaction has a balanced journal entry. Balances, net worth, and reports derive from those lines. The database stores money as integer paise and writes an entire entry in one atomic batch.

- Expense: debit category, credit account.
- Income: debit account, credit category.
- Transfer: debit destination, credit source; never income/expense.
- Split: multiple debit/credit allocations, with exact matching totals.
- A positive person balance means they owe you; a negative balance means you owe them.
- Net worth equals asset balances plus receivables minus payables.

The editor offers searchable allocations and a remainder shortcut for splits. Cash-flow/category reports count category lines only. Account reports show split inflows/outflows separately because source/destination pairings are not recorded.

In Settings, edit names, account types/details, signed opening balances and dates, or add and reparent income/expense categories. Opening dates cannot move after existing activity, and new entries cannot predate their ledger openings. Existing category kinds stay fixed.

Archive/restore is reversible. Accounts and people can only be archived when their opening balance plus all saved transaction allocations is zero. Archived accounts and people are hidden from Accounts & people; their historical transactions remain unchanged. Archived ledgers keep balances, transactions and report history but disappear from new allocation choices. Archiving a parent category archives its entire subtree atomically. Restore the parent first, then individual children. Historical edits may keep their existing archived or parent-category allocations. Reports and category filters include every nesting level and direct historical parent allocations.

## Manual backup and restore

Open `/settings?section=backup`. **Download backup** fetches the latest saved ledger from SQLite, including archived records, opening balances/dates, notes, nested categories and all journal allocations. The versioned JSON file records INR, India timezone and export date/time. Stored text is preserved verbatim. Browser appearance settings and internal database metadata are excluded.

**Choose backup** validates the complete file and shows current/backup record counts without writing anything. Earlier `money-manager-local-ledger` JSON exports are also supported. Download a current backup, acknowledge replacement, and type `REPLACE` to enable **Replace ledger**. Restore replaces everything atomically: an invalid file or failed database statement leaves the previous ledger intact. If another edit lands during review, restore refuses it; **Review again** fetches fresh counts and requires confirmation again. A failed response can be retried with the same operation ID without replaying over newer edits.

Backup files support up to 8 MiB, 2,000 accounts, 2,000 people, 2,000 categories, 20,000 transactions and 100,000 journal allocations. File and record limits are validated before replacement. An empty backup is allowed after explicit confirmation. Local agent JSON imports and manual Google Sheets CSV sync are supported through the [Inbox](docs/inbox.md). Other general CSV/file imports remain v2. Pending Inbox entries are excluded from backups and cleared on full ledger restore.

## Reconciliation checkpoints

The Checkpoints page marks the books reconciled through a date for the entire ledger. Review all accounts, people and transactions, choose the date, acknowledge reconciliation, then click **Mark checkpoint**. Pending Inbox entries through that date must be reviewed or discarded first. A Checkpoints link near the bottom of the sidebar shows the current checkpoint.

Financial changes on or before the checkpoint require a separate warning confirmation: transaction additions (including Inbox approvals), edits, deletions, undo, and historical opening balance/date changes. Moving a transaction checks both its old and new dates. An unchanged save does not invalidate reconciliation. Cosmetic ledger changes do not roll checkpoints back.

Confirming a change invalidates every checkpoint on or after the earliest affected date, and the latest checkpoint strictly before that date becomes current. With checkpoints on 30 September, 10 October and 20 October, editing 15 October rolls back to 10 October; editing 10 October rolls back to 30 September. If none remains, the books are unreconciled. Cancellation and failed writes leave both books and checkpoints unchanged. Invalidated checkpoints are hidden from history by default. Turn on **Show rolled-back checkpoints** beside the history heading to include them in the same list; turn it off to return to valid checkpoints only. Invalidated checkpoints never become valid again automatically; explicitly reconcile again when ready.

Warnings are enforced by the API, and financial changes plus checkpoint invalidation commit atomically. A confirmation applies to the exact request and ledger revision; intervening changes require fresh confirmation. Full SQLite backups preserve checkpoint history. Ledger JSON exports do not contain checkpoints; a JSON restore warns and invalidates all existing checkpoints, since the replaced books need reconciliation again.

## Transaction edit log

Transactions have one internal `modified_at` timestamp. New additions, real edits, Inbox approvals and undo operations set it to the current UTC time; unchanged saves and retries preserve it. Existing entries are initialized from their transaction date at midnight in India time. This metadata is absent from forms and public ledger JSON; it does not change transaction dates or reports. Full SQLite backups preserve it. Historical snapshot imports and manual JSON restores initialize it from the transaction date, since ledger JSON does not contain this metadata.

In Transactions, open **Edit log** to view additions, edits, deletions and undo operations. Expand a change to compare its complete before/after values and journal allocations, with timestamps in India time, sorted newest first by each change's timestamp (with ID as a tie-breaker). Inbox approvals are recorded as additions. History starts when migration 0009 is applied; earlier edits cannot be reconstructed. Unchanged saves and request retries do not create duplicate entries.

**Undo change** asks for confirmation and reverses the latest change to that transaction. Undoing an addition removes it; undoing a deletion restores the same transaction ID, source and allocations. Undo is itself recorded, and its log entry can be undone to reapply the change. Older changes cannot overwrite newer ones. Missing ledgers, incompatible opening dates or category structure can prevent restoration. Undo of an Inbox approval removes the posted transaction but does not recreate the pending Inbox entry or reset sheet sync receipts.

History keeps **the last 30 days, capped at the latest 1,000 changes**. Cleanup runs at startup, hourly while the server is running, on each logged change, and before history is read or undone. Expired history and its undo ability are removed; transactions and balances stay unchanged. Retained log entries cannot be edited or manually deleted. Freed SQLite pages are reused, so the database file may not immediately shrink.

History is stored in SQLite, including the historical ledger names needed to read deleted entries. Financial changes and their log entries commit or roll back together. Full SQLite backups include the history present when they are taken; older snapshots can retain expired history until the normal 30-backup rotation removes them. Manual ledger JSON exports do not include history. A full-ledger JSON restore retains existing history for viewing but disables undo for entries from before the restore.

## Personal migration input

The original CSV-derived snapshot is preserved in `private/initial-ledger.json`, ignored by version control and excluded from frontend assets. It has 13 accounts, 12 people, 11 categories, 18 nonzero opening balances, and 737 transactions including 74 splits. Local SQLite contains the complete migration. The optional Sheets integration runs only when you request a sync.

The seed is first-install tooling and refuses to overwrite an existing or changed ledger. Run migrations alone after normal use. Tests use synthetic fixtures and do not require the private source. Preserve `data/ledger.sqlite`, full database backups and the private migration input before cleaning local data.

## Project layout

```text
src/store.tsx             API actions and loaded ledger state
src/state/store-model.ts  reducer and transaction construction
src/data/repository.ts    async API repository with shared validation
src/lib/                  ledger calculations and India formatting
src/features/             transactions, reports, settings
src/pages/                screen composition and URL filters
src/components/           shared controls, ledger views, charts
src/test/                 synthetic fixtures and interaction/persistence tests
server/index.ts           Hono API entry point
server/api/               persistent mutation operations
server/db/                Drizzle schema, SQL migrations, snapshot repository
server/test/              real SQLite/API/Node HTTP integration tests
shared/                   request/response validation and exact money conversion
scripts/                  offline local migration and parity tools
```

The repository is injectable into `StoreProvider`. The UI updates only after SQLite confirms a write; failed requests leave drafts open. Initial loading has error/retry states and no seed fallback. Network requests time out after 15 seconds. New entry IDs stay stable across retries.

## Design system

Colours use Radix-style twelve-step scales in `src/index.css`: sand neutrals, teal actions, jade income, violet expense, blue transfers, amber notices, and red errors/payables. Charts have legends and accessible tables; expenses are hatched. Controls support keyboard navigation, validation focus, and nested dialogs.

## Current limitations

- Manual JSON backup/restore accepts complete Money Manager backups up to 8 MiB. Automatic full SQLite backups are implemented.
- Other source integrations and duplicate detection are deferred to v2.
- Version 1 is single user and runs on the trusted home network without a login. See [Linux hosting](docs/deployment.md).
- Other open browsers receive changes on reload; live synchronization is not implemented.
- Desktop is the target; there is no dedicated mobile design.

Run `npm run check` locally before pushing. Cloudflare Workers Builds runs the checks and deploys the live app from `main` in the private GitHub repository; see [GitHub delivery](docs/github.md).

The local readiness review is recorded in [docs/readiness.md](docs/readiness.md).

## Active development launcher

The laptop launcher is installed in development mode with `node scripts/install-local-launchers.mjs --dev`. Start/Open runs Vite on port 46382 with React hot reload and the API on port 46381 with Node watch mode. Open `http://127.0.0.1:46382` locally or `http://<laptop-home-network-IP>:46382` on the home network. Both processes stop together through the existing launcher. Source edits appear without a build; API code edits restart the backend automatically. This mode uses the existing configured ledger database.

`npm run dev:local` starts both development processes in a terminal. The normal installer mode and mini PC `--boot` mode continue to use the built application on port 46381. Development and production modes cannot share that API port simultaneously.
