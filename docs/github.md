# GitHub delivery

The private source repository is `nocodeknow/Money-Manager`. Work locally in T3 Code, push a feature branch and open a pull request. The **Project checks** job checks types, lint, formatting, frontend/database/Workers tests, the frontend build and Worker packaging. Merge passing changes to `main`; staging then deploys through GitHub Actions. The initial repository import bootstraps `main`; subsequent changes should use pull requests.

## One-time configuration

Repository **Settings → Secrets and variables → Actions**:

- Secret `CLOUDFLARE_API_TOKEN`: a dedicated deployment token scoped to this Cloudflare account. Use the Edit Cloudflare Workers template and add D1 edit permission for staging migrations. Do not reuse the laptop's Wrangler OAuth session or commit any token.
- Variable `CLOUDFLARE_ACCOUNT_ID`: `b9a82a25c26a78de9d35ba8aafc86736`.
- Variable `STAGING_DEPLOY_ENABLED`: `true` only after the token is saved.
- Variable `PRODUCTION_DEPLOY_ENABLED`: leave unset until the production cutover checklist in [Cloudflare hosting](cloudflare.md) is complete.

Existing Google OAuth and Better Auth secrets stay on the Worker. They are not needed by CI tests. Pull requests receive no Cloudflare credentials. Workflow actions are pinned to commit hashes, the GitHub token has read-only contents permission, and only the `main` branch can deploy. Builds use the lockfile and Node version in `.nvmrc`. Frontend build artifacts contain no database exports and expire after one day.

Use the standard GitHub-hosted Linux runner. Do not enable a second Cloudflare Builds deployment pipeline. Watch included Actions usage in GitHub billing; this workflow does not purchase extra capacity. Private-repository rulesets and required approvals may depend on the GitHub plan; no paid enforcement is assumed here. The pull request process remains the working convention.

## Staging

After checks pass on a push to `main`, the workflow applies ledger and auth migrations to the **staging** D1 database, deploys the checked commit and built frontend, and checks the anonymous session endpoint. Failed migrations stop deployment. Use forward-compatible migrations: database changes are not undone by a code rollback.

If deployment was disabled during the initial import, enable it and run **Actions → Checks and deployment → Run workflow → main → staging**. The same workflow reruns all checks. Verify Google login, password login and the affected signed-in flows on staging after deployment.

## Production

Production is manual and blocked by default. Finish the verified ledger import, auth configuration, independent backup setup and routing first. Only then set `PRODUCTION_DEPLOY_ENABLED=true`. Choose **Run workflow → main → production** to deploy after checks. Production schema migrations are deliberately not automatic: take and verify a backup, rehearse on staging and apply any pending production migrations before dispatch. This also prevents the workflow from filling the empty production database with schema before the complete ledger import.

## Recovery

Inspect the failed Actions job before retrying. Fix code on a branch and merge a passing pull request. Revert a faulty application commit through another pull request when appropriate. Do not rewrite migration files that have already run. Restore data from a verified backup into a fresh database when needed; an application rollback does not restore data.

References: [Cloudflare GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/), [GitHub workflow security](https://docs.github.com/en/actions/reference/security/secure-use).
