# GitHub delivery through Cloudflare

Test locally, then merge a finished change into `main`. Cloudflare Workers Builds runs the automated checks and deploys directly to the live app if they pass. There is one cloud Worker (`money-manager`), one real D1 database (`money-manager-production`) and one deployment branch (`main`). GitHub Actions and preview builds are disabled. There is no staging deployment or separate release branch.

## Everyday updates

1. Develop locally. A temporary feature branch and pull request can keep each update reviewable; neither creates a cloud environment.
2. Run `npm run cloud:build` locally. It checks types, lint, formatting, all tests, frontend build and Worker packaging. Use synthetic local data to exercise the affected flows.
3. Push the finished feature branch, review its pull request and merge into `main`.
4. Cloudflare builds the committed version and deploys it to the live app after checks pass.
5. Verify the affected live behavior. Normal code deployments retain the existing D1 data and auth secrets.

## Cloudflare settings

| Setting                   | Value                              |
| ------------------------- | ---------------------------------- |
| Worker                    | `money-manager`                    |
| Repository                | `nocodeknow/Money-Manager`         |
| Deployment branch         | `main`                             |
| Root directory            | `/`                                |
| Build command             | `npm ci && npm run cloud:build`    |
| Deploy command            | `npm run cloud:publish`            |
| Build variable            | `SKIP_DEPENDENCY_INSTALL=1`        |
| Node version              | `22.23.3`, from `.nvmrc`           |
| Dependency caching        | Enabled                            |
| Excluded paths            | `docs/*`, `README.md`, `AGENTS.md` |
| Other branches / Previews | Disabled                           |

The Cloudflare GitHub App connection and its stored deployment token handle routine builds; the temporary setup token is not the deployment token. Runtime Google and Better Auth secrets stay on the live Worker. Do not set `NODE_ENV=production` during installation because build tools are development dependencies. Workers Builds uses Cloudflare's build allowance; no GitHub Actions compute is used.

`npm run check` type-checks once, runs all tests and builds assets. A standalone `npm run build` also type-checks. The `cloud:build:production` and `cloud:publish:production` names are compatibility aliases for the same live workflow, not separate environments.

## Local development

The `local` Wrangler environment is a laptop-only simulation. Its database IDs are placeholders, remote bindings are disabled, and it is never deployed. `npm run cloud:dev` uses `127.0.0.1:46384`; the automated Workers tests use local D1 and mock Google responses. No real production database is needed for tests.

For the Node/Vite UI, use a separate synthetic development database, preserving the original ledger recovery copy:

```bash
MONEY_MANAGER_DB=data/development.sqlite npm run db:setup:local
MONEY_MANAGER_DB=data/development.sqlite npm run dev:api
# In another terminal:
npm run dev
```

Keep production as the sole writable live ledger. Local test edits never sync to production.

## Database changes and recovery

Production schema migrations are deliberate, separate operations. Verify a full backup, test the migration locally on a restored copy, and apply a forward-compatible migration before releasing code that needs it. Do not run migrations inside request handlers or automatically import the original ledger on deployment. Code rollback does not undo database changes.

Inspect failed builds under **money-manager → Deployments / Builds**. Fix locally and push a correction, or revert an application change through a pull request. Never edit already-applied migration files. The independent-backup task remains open in [operations](operations.md) under the owner's explicit deferral.

References: [Build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [Branch control](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/), [Build watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/).

## Custom domain

The live URL is `https://money-manager.meegonemad.qzz.io`. The custom domain and canonical auth origin are declared in `wrangler.jsonc`, so GitHub deployments retain them. Cloudflare manages DNS and HTTPS for the custom domain. The local simulation explicitly has no routes.

The workers.dev address remains available for old browser bookmarks, which redirect to the new origin before auth or ledger loading. Static assets remain served directly from Cloudflare; API access requires the canonical origin and approved authentication. No database migration, account recreation or password reset is needed for the domain change.

## Release guards and startup timing

`cloud:publish` now checks production ledger and auth migration registrations before deploying, then runs an anonymous production smoke check against the built entry asset. Missing migrations stop publication; no migrations are applied automatically. See [startup and release safeguards](startup-and-releases.md) for failure handling, runtime selection, timing definitions and baseline collection.
