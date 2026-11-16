# Runtime readiness

Production runs on Cloudflare Workers + D1 with approved-account authentication. See [cloud hosting](cloudflare.md), [sign-in](auth.md) and [operations](operations.md) for deployment status and outstanding operational tasks.

`npm run check` verifies types, lint, formatting, frontend tests, SQLite/API tests, Cloudflare tests and the frontend build. Local Node.js/SQLite tooling supports development and recovery; see [local development](deployment.md).

Preserve the original local database and private migration backups as recovery artifacts. Production is the sole writable live ledger.
