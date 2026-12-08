> 🤖 This README was written by AI.

<div align="center">
  <img src="src/assets/logo.svg" alt="Money Manager logo" width="64" />

# Money Manager

Your money, accounts and shared expenses in one place.

**🖥️ Desktop & laptop · 🇮🇳 INR · 🔒 Private access**

[Open the app](https://money-manager.meegonemad.qzz.io) · [Local setup](docs/deployment.md) · [Cloud hosting](docs/cloudflare.md)

</div>

---

## ✨ What it does

- **Track money** — income, expenses, transfers and split transactions.
- **See the big picture** — net worth, cash flow and category reports.
- **Manage accounts & people** — balances, ledgers and who owes whom.
- **Stay in control** — review agent imports, reconcile checkpoints and undo recent changes.
- **Make it yours** — themes and backgrounds, plus ledger backup and restore.

## 🚀 Get started

Use the [live app](https://money-manager.meegonemad.qzz.io) with an approved account. Press **N** to add a transaction.

For local development, use **Node.js 22.13+ or 24+**:

```bash
npm ci
```

Follow the [local setup guide](docs/deployment.md) to configure a separate development database, then run the API and frontend in two terminals:

```bash
npm run dev:api
npm run dev
```

Open **http://127.0.0.1:46382**. Run `npm run check` before pushing changes.

## 📚 More details

[Sign-in](docs/auth.md) · [Inbox](docs/inbox.md) · [Agent imports](docs/agent-import.md) · [Backups & operations](docs/operations.md) · [Deployment](docs/github.md) · [Live classification goal](docs/live-classification-goal.md)

## Repository guide

- `src/` contains the React application, feature components, shared UI and frontend tests.
- `server/` contains the API, authentication, database schema and migrations, and server tests. `cloudflare/test/` covers the Worker runtime.
- `shared/` holds contracts and logic used by the frontend and server.
- `scripts/` contains local database, backup, benchmark and release utilities.
- `SMS Companion/` is the Android SMS forwarder. See [AGENTS.md](AGENTS.md) for its build instructions.
- `public/` holds static app assets; `src/assets/` contains images and `src/assets/icons/` contains SVG icons imported by the frontend.
- `docs/` contains architecture decisions (`docs/adr/`), deployment and operations guides, and performance evidence. Start with [the docs index](docs/README.md), [backend architecture](docs/backend.md), [local deployment](docs/deployment.md), or [Cloudflare hosting](docs/cloudflare.md).

Local databases, credentials, exports and backups live in ignored `data/` and `private/` directories. They can contain irreplaceable financial data; follow [operations](docs/operations.md) before cleaning them. `node_modules/`, `dist/`, `.wrangler/` and `cloudflare-bindings.d.ts` are generated locally. Use the Node version in `.nvmrc`, then `npm ci` to restore dependencies and generate Cloudflare bindings.

Built with React, TypeScript, Tailwind CSS and Hono. The live app runs on Cloudflare Workers + D1 (with Gmail Pub/Sub + `SMS Companion/` Android SMS ingestion); local development uses Node.js + SQLite.
