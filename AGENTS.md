**Instructions**

1. Do not design for mobile responsiveness. This app is made for desktop and laptop alone.
2. Always look for reusable components before building new ones. Re-use existing ones if available.
3. Use `/home/suganthan/Files/LLM Wiki/Instructions/VPS Build Guide.md` for building Android apps (`SMS Companion/`) on the `android-build` VPS.
4. The Android SMS forwarder companion app lives in `SMS Companion/` and posts transaction SMS directly to `/api/ingest/sms`.

---

## Repository Map

- `src/` — React + TypeScript + Tailwind frontend:
  - `src/pages/` — Route-level views (`Overview`, `Transactions`, `Accounts`, `Ledger`, `Inbox`, `Checkpoints`, `Reports`, `Settings`, `ClientPortal`, `SignIn`, `AgentConsent`)
  - `src/features/` — Domain-grouped feature modules (`transactions/`, `settings/`, `checkpoints/`, `reports/`)
  - `src/components/ui/` — Reusable primitive UI components (buttons, modals, comboboxes, date pickers, tables, badges)
  - `src/components/` — App-level shared components (`ledger-statement.tsx`, `charts.tsx`, `txlist.tsx`, etc.)
  - `src/providers/` & `src/state/` — Context providers and client store model
  - `src/lib/` & `src/hooks/` — Frontend helpers, formatters, icon mappings, and custom hooks
  - `src/assets/` & `src/assets/icons/` — Imported images, avatars, and SVG icons
  - `src/test/` — Vitest + Testing Library frontend tests and `fixtures/`
- `server/` — Hono API, Better Auth, MCP server, and Drizzle database layer:
  - `server/api/` — HTTP route handlers (`ledger`, `inbox`, `raw-ingest`, `hermes-webhook`, `hermes-debouncer`, `client-portal`, `backup`, `checkpoints`, `settings`, etc.)
  - `server/auth/` — Auth config, OAuth resource/provider setup, and `migrations/`
  - `server/db/` — Drizzle schema, repository, SQLite/D1 adapters, and `migrations/`
  - `server/test/` — Server and database tests
  - `server/cloudflare.ts` — Cloudflare Worker entrypoint; `server/start.ts` — local Node server entrypoint
- `shared/` — Cross-boundary TypeScript contracts, Zod schemas, money math, and domain logic shared between `src/` and `server/`
- `cloudflare/test/` — Cloudflare Workers & D1 integration tests (Vitest + `@cloudflare/vitest-plugin`)
- `scripts/` — Local DB utilities (`migrate-local`, `seed-local`, `backup-local`, `verify-local`), Cloudflare export/backup scripts, and release preflight/smoke checks
- `SMS Companion/` — Android SMS forwarder companion app (Gradle/Kotlin)
- `docs/` — Documentation index (`docs/README.md`), guides, `docs/adr/` for Architecture Decision Records, and `docs/performance/`
- `public/` — Static PWA assets (`manifest.webmanifest`, `sw.js`, `_headers`, `icons/`)

### Ignored & Local-Only Directories

- `data/` — Local SQLite development database (`ledger.sqlite`) and local imports
- `private/` — Personal migration artifacts, MCP credentials, and local/Cloudflare recovery backups (`private/backups/`, `private/cloudflare/`). Follow `docs/operations.md` before deleting recovery artifacts.
- `node_modules/`, `dist/`, `dist-demo/`, `.wrangler/`, `cloudflare-bindings.d.ts` — Generated locally (`npm ci` regenerates `cloudflare-bindings.d.ts` via `postinstall`)

## Key Commands

Use the Node version in `.nvmrc` (`22.23.3`, or Node `24+`).

- `npm run dev:api` — Start local Hono API server (`127.0.0.1:46381`)
- `npm run dev` — Start Vite frontend dev server (`127.0.0.1:46382`)
- `npm run typecheck` — Typecheck frontend, server, and Cloudflare Worker configs
- `npm run lint` — ESLint (`--max-warnings 0`)
- `npm run format:check` / `npm run format` — Prettier check / write
- `npm run test` — Run frontend + server/DB Vitest suites
- `npm run test:cloud` — Run Cloudflare Worker Vitest suite
- `npm run check` — Full verification gate (`typecheck`, `lint`, `format:check`, `test`, `test:cloud`, `build:assets`)

## Conventions

- **Reuse UI primitives**: Check `src/components/ui/` and `src/components/` before creating new components.
- **Keep shared contracts in `shared/`**: Types and validation schemas used by both frontend and backend belong in `shared/`.
- **Migrations are append-only**: Never edit applied SQL migrations in `server/db/migrations/` or `server/auth/migrations/`.
- **Keep assets organized**: Place imported SVG/image assets under `src/assets/` (icons in `src/assets/icons/`), and static public files under `public/`.
