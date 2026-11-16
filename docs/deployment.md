# Local development

The live app runs on [Cloudflare Workers + D1](cloudflare.md). Releases use [GitHub delivery](github.md). Use local databases for development and recovery only; keep the original ledger database as a recovery artifact.

## Setup

Use Node.js 22.13+ or 24+. Install dependencies and initialize a separate, empty development database:

```bash
npm ci
MONEY_MANAGER_DB=data/development.sqlite npm run db:migrate:local
```

Run the API and frontend in separate terminals:

```bash
HOST=127.0.0.1 MONEY_MANAGER_DB=data/development.sqlite npm run dev:api
```

```bash
npm run dev
```

Open **http://127.0.0.1:46382**. The frontend proxies API calls to port 46381. Local edits do not sync to production. The local Node API has no login; bind it to loopback for development.

Optional environment settings are documented in [.env.example](../.env.example). Set `MONEY_MANAGER_DB` explicitly to keep development separate from the original recovery database. Do not seed or reset that recovery database.

## Checks and recovery

Run `npm run check` before pushing. See [backend implementation](backend.md) for SQLite tooling and [operations](operations.md) for production backups and recovery.
