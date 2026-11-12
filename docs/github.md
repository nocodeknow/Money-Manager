# GitHub delivery through Cloudflare

Source stays in the private `nocodeknow/Money-Manager` repository. Test locally in T3 with `npm run check`, push a feature branch and open a pull request. Merge to `main` when ready; Cloudflare Workers Builds checks and deploys staging. GitHub Actions is disabled for this repository, and no Actions workflow is maintained.

Setup status: the account owner has reported completing the Cloudflare GitHub App setup. The first native build and deployment still need verification; a successful existing staging URL alone does not prove the repository connection works.

## Connect the existing staging Worker

In Cloudflare, open **Workers & Pages → money-manager-staging → Settings → Builds → Connect**. Authorize the **Cloudflare Workers & Pages** GitHub App and select `nocodeknow/Money-Manager`. The account owner must approve this connection; the Git token saved in T3 does not authorize Cloudflare's GitHub App.

Use these settings:

| Setting                              | Value                           |
| ------------------------------------ | ------------------------------- |
| Repository                           | `nocodeknow/Money-Manager`      |
| Deployment branch                    | `main`                          |
| Root directory                       | `/`                             |
| Build command                        | `npm ci && npm run cloud:build` |
| Deploy command                       | `npm run cloud:publish:staging` |
| Build variable                       | `SKIP_DEPENDENCY_INSTALL=1`     |
| Node version                         | `22`, from `.nvmrc`             |
| Builds for other branches / Previews | Disabled                        |

Let Cloudflare create its build deployment token. Add **Account → D1 → Edit** to that token in **My Profile → API Tokens**, scoped to this account, because the staging publish command applies both ledger and auth migrations. The generated token's default permissions do not include D1 operations. No Cloudflare token needs to be stored in GitHub or pasted into T3.

Existing Google and Better Auth runtime secrets stay on the staging Worker. They are not build variables. Do not set `NODE_ENV=production` during dependency installation, because the build needs development tools.

The install uses the lockfile. `cloud:build` runs types, lint, formatting, all tests, frontend build and staging Worker packaging. Publishing occurs only if these succeed. `cloud:publish:staging` applies migrations to staging before deploying. Use forward-compatible migrations; code rollback does not restore database state. Verify `/api/session`, sign-in and the affected signed-in flows after deployment.

## Production and recovery

Connect only staging during this rollout. Production routing remains disabled and the real ledger is still local. Complete the [production cutover checklist](cloudflare.md) before configuring a separate production release process. Never point this staging publish command at production.

If a build fails, inspect **Worker → Deployments / Builds**, fix locally and push the correction. Keep independent verified database backups. Revert faulty application changes with a pull request; do not modify applied migration files. A data restore must use a verified backup and a fresh database.

Workers Builds uses Cloudflare's build allowance, separate from GitHub Actions. Monitor that allowance and retain the Free plan; this setup does not purchase additional capacity. Do not enable a second automatic deployment pipeline.

References: [Build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [Wrangler environments](https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/#wrangler-environments), [Build image](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/), [Build limits](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/).
