# Money Manager

A desktop-first, light-theme, INR-only personal finance app for one user. React loads its ledger from a Hono API backed by Cloudflare D1. Transactions and account/person/category settings persist after reloads.

The **database, local API, frontend persistence, and ledger settings are implemented**. Full manual backup/restore is implemented. Passcode protection is deferred to v2. Nothing is deployed. See [backend implementation and local setup](docs/backend.md).

## Run it locally

Use Node 22.13+ in the 22.x line (`.nvmrc`), or Node 24+. CI uses Node 22.

```bash
npm ci
npm run build             # frontend assets for the local Worker
npm run db:migrate:local   # apply local SQL migrations
npm run db:seed:local      # first installation only; requires private migration input
npm run dev:api           # app + API on http://127.0.0.1:8787
```

This workspace already has the migrated local database. Start `npm run dev:api` to use it. To rebuild and start the complete local app in one command, use `npm run preview:local`.

For frontend hot reload, keep `npm run dev:api` running in one terminal and run `npm run dev` in another. Vite forwards `/api` to the local Worker. `npm run preview` also forwards API calls and requires the local Worker. All commands use local D1; no Cloudflare account is needed.

```bash
npm run check             # types, lint, formatting, tests, build, offline Worker packaging
npm run check:worker      # package built assets + Worker without uploading anything
npm run db:verify:local   # read-only initial-migration parity check (before ledger edits)
npm run worker:types      # regenerate Worker bindings after configuration changes
npm run test:watch        # frontend tests during development
```

Stack: React 19, Vite, Tailwind CSS v4, TanStack Router, React Hook Form, Zod 4, Hono, Drizzle, D1, Wrangler, Radix Dialog/Popover, DayPicker, and lucide-react. Charts use SVG. Routes use browser history; the Worker serves SPA routes from assets and handles `/api` first. Filters/report selections use validated URL search parameters. Sidebar collapse is a browser preference; ledger changes are stored in D1.

The optional `build:demo` single-file build still requires the API and is no longer an offline ledger. Open `/components` for the component gallery. Settings uses URL sections such as `/settings?section=accounts` and `/settings?section=categories`. Backup and restore downloads the latest database snapshot and validates a complete backup before replacing the ledger.

## Screens

| Screen            | Features                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| Overview          | Net worth as of a date, monthly flows, account balances, recent entries, owed/owing                       |
| Transactions      | Daybook across all accounts; search/type filters, sorting, create/edit all four types, confirmed deletion |
| Ledger            | Transactions layout for one selected account/person, with a running balance column                        |
| Reports           | Cash flow, nested category totals, month-end account balances and net worth                               |
| Accounts & people | Balances, ledger preview and Open Ledger, persistent creation of accounts and people                      |
| Settings          | Persistent ledger management, nested categories, opening corrections, archiving, full JSON backup/restore |
| Review inbox      | Public Sheets CSV sync, editable review, expense/income/transfer/split approval and discard               |

Press **N** when not typing to open Add transaction.

Ledger reuses the Transactions layout and controls, adding a required single account/person selector and a Running balance column. Open `/ledger` and choose one account or person, or use **Open Ledger** from Accounts & people. Running balances include the selected account's opening balance and all its earlier journal allocations, including split shares; search, sorting and pagination do not change those calculations. Ledger defaults to ascending dates and the last 15 days. Horizontal All time, 7 Days, 15 Days, 30 Days and Custom buttons sit below search; selecting Custom reveals the shared native date range picker to its right. The opening balance beside these controls includes all entries before the range's first day. The account selector replaces the type picker in Ledger, and its Category / account column lists only the counterpart ledgers. Transactions remains the daybook across all accounts.

## Review inbox

The Inbox pulls a published Google Sheets CSV when you click Sync from Sheets. Review and approve each entry using the existing transaction form; imported references are temporary hints, and descriptions are optional. See [setup and sync behavior](docs/inbox.md).

## Finance model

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

Open `/settings?section=backup`. **Download backup** fetches the latest saved ledger from D1, including archived records, opening balances/dates, notes, nested categories and all journal allocations. The versioned JSON file records INR, India timezone and export date/time. Stored text is preserved verbatim. Browser appearance settings and internal database metadata are excluded.

**Choose backup** validates the complete file and shows current/backup record counts without writing anything. Earlier `money-manager-local-ledger` JSON exports are also supported. Download a current backup, acknowledge replacement, and type `REPLACE` to enable **Replace ledger**. Restore replaces everything atomically: an invalid file or failed database statement leaves the previous ledger intact. If another edit lands during review, restore refuses it; **Review again** fetches fresh counts and requires confirmation again. A failed response can be retried with the same operation ID without replaying over newer edits.

Backup files support up to 8 MiB, 2,000 accounts, 2,000 people, 2,000 categories, 20,000 transactions and 100,000 journal allocations. These are application bounds, not a guarantee that maximum-size data fits every Workers runtime limit. Structural D1 limits are enforced before any replacement. An empty backup is allowed after explicit confirmation. General CSV/file imports remain v2. Daily Google Sheets delivery is supported through the [Inbox sender](docs/inbox.md). Pending Inbox entries are excluded from backups and cleared on full ledger restore.

## Personal migration input

The original CSV-derived snapshot is preserved in `private/initial-ledger.json`, ignored by version control and excluded from frontend assets. It has 13 accounts, 12 people, 11 categories, 18 nonzero opening balances, and 737 transactions including 74 splits. Local D1 contains the complete migration. No bank, spreadsheet, or other external source is contacted.

The seed is first-install tooling and refuses to overwrite an existing or changed ledger. Run migrations alone after normal use. Tests use synthetic fixtures and do not require the private source. Preserve `.wrangler/state/v3/d1` and the private migration input before deleting local development state.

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
server/test/              real Workers/D1 integration tests
shared/                   request/response validation and exact money conversion
scripts/                  offline local migration and parity tools
```

The repository is injectable into `StoreProvider`. The UI updates only after D1 confirms a write; failed requests leave drafts open. Initial loading has error/retry states and no seed fallback. Network requests time out after 15 seconds. New entry IDs stay stable across retries.

## Design system

Colours use Radix-style twelve-step scales in `src/index.css`: sand neutrals, teal actions, jade income, violet expense, blue transfers, amber notices, and red errors/payables. Charts have legends and accessible tables; expenses are hatched. Controls support keyboard navigation, validation focus, and nested dialogs.

## Current limitations

- Manual backup/restore accepts complete Money Manager backups up to 8 MiB; scheduled backups remain v2.
- Other source integrations, duplicate detection, edit history, deleted-entry recovery, scheduled backups, and passcode/90-day sessions are deferred to v2.
- Version 1 is strictly single user and has no application login or access protection. No deployment has been performed.
- Other open browsers receive changes on reload; live synchronization is not implemented.
- Desktop is the target; there is no dedicated mobile design.

GitHub Actions runs `npm run check` once the project is in a GitHub repository.

The local readiness review is recorded in [docs/readiness.md](docs/readiness.md). Worker packaging checks use `--dry-run`; they do not deploy or create Cloudflare resources. Production free-tier CPU usage still requires separate verification.
