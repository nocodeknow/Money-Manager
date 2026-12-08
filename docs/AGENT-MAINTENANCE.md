# Agent Maintenance & Safe Change Recipes

Use this guide alongside [`AGENTS.md`](../AGENTS.md) when modifying Money Manager. Every section lists the exact files to touch and the tests that guard that area.

## 1. Adding or Modifying a Ledger API Endpoint

1. Define/update the Zod request & response contract in `shared/` (`contracts.ts`, `backup.ts`, `checkpoints.ts`, `inbox.ts`, etc.).
2. Implement the DB logic in `server/api/` using `LedgerDatabase` (`server/db/sqlite.ts`) so it works identically on local SQLite and Cloudflare D1.
   - Multi-statement writes **must** run in a single `db.batch([...])` (never split a financial write across batches).
   - Mutations affecting posted dates must integrate with checkpoint protection (`server/api/checkpoints.ts`) and append-only history (`server/api/history-storage.ts`).
3. Wire the route in `server/index.ts` (automatically served by both local Node and Cloudflare Worker under owner auth).
4. Wire the frontend client method in `src/data/repository.ts` and store action in `src/store.tsx`.
5. Add tests in `server/test/` and verify `npm run test:db` + `npm run test:cloud`.

## 2. Changing the Database Schema

- **Ledger tables** live in `server/db/schema.ts` and migrate via `server/db/migrations/`.
- **Auth & Client Portal tables** migrate via `server/auth/migrations/` (`auth_migrations` table).
- **Never edit an already-applied `.sql` migration file.** Create a new numbered migration.
- After adding a migration:
  - Run `npm run test:db` (includes `server/test/database.test.ts` and `server/test/auth-schema.test.ts`).
  - Run `npm run test:cloud` (applies migrations to Miniflare D1).
  - Before deploying to Cloudflare production, apply migrations explicitly — `npm run cloud:preflight` blocks deployment if any migration file is unapplied in production D1.

## 3. Adding or Updating an MCP Tool (`/api/agent/mcp`)

1. Define input/output Zod schemas in `shared/`.
2. Register the tool in `server/agent-mcp.ts` with accurate `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`).
3. **Scope check**: Any tool that reads transactions, inbox items, raw ingest events, or backups **must** check `if (!canReadTransactions) throw new ApiError(403, ...)`.
4. Add/update tests in **both** `cloudflare/test/agent-mcp.test.ts` and `cloudflare/test/agent-oauth.test.ts` (testing both `allowRead = true` and `allowRead = false`).

## 4. Modifying Cloudflare Worker Config (`wrangler.jsonc`)

- Remember that top-level bindings (`durable_objects`, `d1_databases`, `vars`) are **not inherited** by `env.local`. Keep `env.local` in sync so local Worker tests match production without Wrangler warnings.
- Run `npm run cloud:types` if you add/change bindings so `cloudflare-bindings.d.ts` stays accurate.

## 5. Adding Frontend Features

1. Check `src/components/ui/` first (dialogs, comboboxes, date pickers, badges, metric cards, ledger tables, buttons, tabs).
2. Validate API responses through `shared/` Zod schemas in `src/data/repository.ts`.
3. Never use `dangerouslySetInnerHTML`, `innerHTML`, or store financial data in `localStorage`/`sessionStorage`.
4. Keep `src/assets/` lightweight — prefer clean SVGs or WebP (64×64 for icons) rather than multi-resolution `.ico` or large PNGs.

## 6. Updating `SMS Companion/` (Android)

- Any new Gson-serialized data class or enum must have a `-keep` rule in `SMS Companion/app/proguard-rules.pro` (release builds use `minifyEnabled true`).
- Secrets (like the forwarding API key) must go through `SecretStore` (`AndroidKeyStore` AES-256-GCM), never plaintext `SharedPreferences` or hardcoded constants.
- Outbound endpoints must remain HTTPS-only (`EmailForwarder.kt` + `res/xml/network_security_config.xml`).
- Build and test on the `android-build` VPS following `/home/suganthan/Files/LLM Wiki/Instructions/VPS Build Guide.md`.

## 7. Local Git Hook (Optional Safety Net)

Install the repo's pre-push hook once per clone so pushes automatically run typecheck, lint, and formatting checks (and the full `npm run check` suite when pushing to `main`):

```bash
npm run hooks:install
```
