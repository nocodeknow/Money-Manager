# Money Manager — Agent Instructions

## Core Rules

1. **Desktop & laptop only**: Do not design for mobile responsiveness. This app is made for desktop and laptop alone.
2. **Reuse before building**: Always check `src/components/ui/` and `src/components/` before creating new UI components.
3. **Android companion builds**: Use `/home/suganthan/Files/LLM Wiki/Instructions/VPS Build Guide.md` for building `SMS Companion/` on the `android-build` VPS.
4. **SMS Companion contract**: The Android SMS forwarder lives in `SMS Companion/` and posts transaction SMS directly to `/api/ingest/sms` using the `X-Forwarder-Key` header over HTTPS.

## Runtime & Mandatory Verification

- **Node version**: Always use the version pinned in `.nvmrc` (`nvm use` → Node `22.23.3`, or Node `24+`). Unsupported Node versions (like `23.x`) break `node:sqlite` tests.
- **Before finishing any change**, run the full verification gate and leave it 100% green:
  ```bash
  npm run cloud:build
  ```
  This runs `npm run check` (`typecheck` for frontend/server/cloud, `lint --max-warnings 0`, `format:check`, `test:frontend`, `test:db`, `test:cloud`, `build:assets`) plus the Cloudflare Worker dry-run bundle check. Production deploys run via Cloudflare Workers Builds on `main` (GitHub Actions and preview builds are disabled; see [`docs/github.md`](docs/github.md)).
- **Fast targeted loops while iterating**:
  - Frontend tests: `npx vitest run src/test/<file>.test.tsx`
  - Server/DB tests: `npx vitest run --config vitest.server.config.ts server/test/<file>.test.ts`
  - Cloudflare Worker tests: `npx vitest run --config vitest.cloudflare.config.ts cloudflare/test/<file>.test.ts`

## Non-Negotiable Invariants (Never Break These)

1. **Double-entry integer paise math**: All monetary values in SQLite/D1 are integer paise (`toPaise` / `fromPaise` in `shared/money.ts`). Every transaction must balance (`sum(debit_paise) == sum(credit_paise)`), and `transactions.posted` is only flipped to `1` as the final statement of an atomic `db.batch([...])`.
2. **Immutable migrations**: Never edit previously applied SQL files in `server/db/migrations/` or `server/auth/migrations/`. Always add a new numbered migration and keep ledger (`DB`) and auth (`AUTH_DB`) migrations cleanly separated.
3. **Fail-closed auth & strict boundaries**:
   - Production APIs must fail closed when auth env vars are missing (`server/auth/config.ts`).
   - Mutations and sensitive reads (`/api/backup`, `/api/snapshot`, `/api/transaction-history`, `/api/checkpoints`, `/api/inbox`, `/api/inbox/pending-raw`) require fresh, uncached sessions (`server/auth/access.ts`).
   - Client Portal queries (`server/api/client-portal.ts`) must **only** project assigned `person` ledger lines — never notes, counterparties, or other split parties.
   - MCP tools (`server/agent-mcp.ts`) that read ledger, inbox, raw events, or backups **must** check `canReadTransactions` (`transactions:read` scope).
4. **No offline financial caching or secret leaks**:
   - `public/sw.js` must never cache `/api/*` or financial data.
   - Never log request bodies, notes, merchant names, or tokens in server error handlers.
   - Never commit secrets or personal data — `data/`, `private/`, `.env*`, and `.dev.vars*` are gitignored.
   - `/api/ingest/sms` and `/api/ingest/webhook/:source` accept secrets via headers only (never query strings).
5. **Android Companion security**: Keep `allowBackup="false"`, `network_security_config.xml` (cleartext disabled), HTTPS-only forwarding, `SecretStore` (AndroidKeyStore AES-GCM), and `proguard-rules.pro` Gson keep rules intact.

## Repository Map

- `src/` — React 19 + TypeScript + Tailwind v4 + TanStack Router frontend (`src/components/ui/` reusable kit, `src/features/` domain UI, `src/pages/` routes, `src/store.tsx` ledger state, `src/data/repository.ts` API client).
- `shared/` — Zod schemas & domain logic shared by frontend, Node server, and Cloudflare Worker.
- `server/` — Hono API (`server/index.ts` shared ledger routes, `server/cloudflare.ts` Cloudflare Worker entry + auth/portal/MCP/ingest, `server/start.ts` local Node host, `server/db/` Drizzle schema + SQLite/D1 adapters).
- `cloudflare/test/` — Miniflare/Vitest Cloudflare Worker integration tests (auth, OAuth, MCP, client portal, D1 runtime).
- `scripts/` — Local DB utilities, backups, benchmarks, and `release-preflight.ts` / `release-smoke.ts`.
- `SMS Companion/` — Kotlin + Jetpack Compose Android SMS forwarder.
- `docs/` — Architecture, operations, ADRs, and safe change recipes (see [`docs/AGENT-MAINTENANCE.md`](docs/AGENT-MAINTENANCE.md) and [`docs/README.md`](docs/README.md)).
