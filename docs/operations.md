# Operations and unresolved tasks

## Priority: independent production backup (deferred by owner)

- [ ] Choose a protected backup destination outside Cloudflare and this laptop.
- [ ] Schedule full production SQL exports, verify restores and define retention.
- [ ] Confirm backups include auth tables and preserve the matching Better Auth secret securely.

On 12 November 2026, the owner explicitly chose to defer independent backups and use Cloudflare as the sole writable ledger after cutover. Do not treat this task as completed or block the agreed migration on choosing storage. Remind the owner at the next production operations review or before the next production schema change until resolved. This document is a persistent checklist, not an automatic reminder service.

D1 Time Travel remains available, but an independent off-device backup schedule is not configured. Migration snapshots and verified exports on this laptop are recovery artifacts, not another active ledger; retain them. Do not delete the original local database or re-enable local financial edits after cloud cutover.

## Production ledger cutover — 12 November 2026

- [x] Owner stopped local financial edits; local service was inactive and disabled.
- [x] Took a final consistent snapshot and verified its SQL round trip.
- [x] Confirmed production D1 was empty and imported the complete ledger.
- [x] Exported production, verified integrity and foreign keys, and matched all 14 original table row counts and SHA-256 hashes to the final snapshot.
- [x] Applied separate production auth migrations.
- [x] Configure production Worker authentication secrets; Google accepted the production callback and proceeded to sign-in.
- [x] Connect and verify production delivery through the Cloudflare GitHub App (build `7d5588f1-7a51-4aae-8ff9-ac5694888e38`, commit `0be56a7`).
- [x] Enable the production route; verify configured session status, denied anonymous ledger access, Google flow and production D1 bindings.
- [x] Owner confirmed that real ledger records appear after production registration on 13 November 2026. Production cutover is complete.

Production database: `money-manager-production`. Private migration artifacts are in the ignored `private/cloudflare/2026-11-12T18-13-20.485Z/` directory. Do not commit financial exports. Production is live at `https://money-manager.meegonemad.qzz.io`. The old staging deployment is retired; use only the production URL. Make all new live financial edits in production. Keep the local host inactive and retain its database as a recovery artifact.

Future code deployments must preserve D1 data. Never rerun the initial full SQL import on the active production database.

## Single live deployment — 13 November 2026

The owner chose local testing followed by direct deployment from `main`, with no staging cloud app or separate release branch. The `local` Wrangler environment simulates Workers/D1 on the laptop using placeholder database IDs and remote bindings disabled. Preserve the live D1 database and auth secrets. A verified export of the retired test database was saved under ignored `private/backups/cloudflare/` before retirement. The independent production backup task above remains deferred and open.

## Gemini OAuth activation — 15 November 2026

The deployed MCP code initially advertised OAuth registration while production was still missing the agent and OAuth provider tables. Live D1 inspection confirmed the missing `oauthClient` table. After a verified full SQL export and a migration rehearsal on its restored copy (all 20 existing table manifests unchanged; integrity and foreign-key checks passed), applied ledger migration `0015_agent_inbox_imports.sql` through `DB` and auth migration `0003_agent_oauth.sql` through `AUTH_DB` to `money-manager-production`.

Recovery artifacts are under ignored `private/backups/cloudflare/production-2026-11-15T06-35-36.352Z.sql*`. A live OAuth registration smoke test returned HTTP 201; its temporary diagnostic client was removed immediately. No diagnostic Inbox entries or ledger transactions were posted. The owner should discard the failed Gemini connection attempt and reconnect with the MCP URL, leaving Client ID and Client secret blank. Actual Gemini sign-in/consent and scheduled delivery still need owner verification. The deferred off-device backup schedule remains open.

## MCP comparison schema repair — 16 November 2026

Authenticated live MCP comparison reads returned tool errors with status 503 while instructions and checkpoint reads succeeded. Production was missing ledger migrations `0016_stormy_khan.sql` and `0017_agent_review_safe_delivery.sql`; comparison reads depended on the absent `inbox_read_state` table and bank-reference columns. The application code already contained the fix's required schema migration.

Exported production and verified its restore, rehearsed both pending migrations on the restored copy, then applied them through `DB` to `money-manager-production`. A second verified export confirmed all original columns and rows in the 29 retained tables were unchanged, including ledger, Inbox, receipts and auth data. Both live comparison tools then returned successful structured data. No diagnostic transactions or Inbox entries were submitted. Recovery artifacts are under ignored `private/backups/cloudflare/production-2026-11-16T13-43-38.964Z.sql*` and `production-2026-11-16T13-45-25.984Z.sql*`.

Before future Worker releases that introduce database dependencies, inspect pending migrations and apply the required schema migrations after backup and restore rehearsal. A successful local test suite does not establish that production has the corresponding schema. Existing Gemini OAuth grants still need fresh consent for `transactions:read`; a named agent token's successful reads do not verify Gemini's grant.

Redeployed the production `money-manager` Worker as version `b10609b0-cc98-467c-8f92-b14d2d25029f` after `npm run check` passed under Node 24 (235 frontend, 139 server/database and 45 Cloudflare tests, plus type checks, lint, formatting and build). Node 23 in the default shell is outside the project's supported engines and fails Better Auth's SQLite introspection test; use a supported Node version for validation.

Luna independently verified authenticated reads against the hosted MCP after deployment: initialization, tool discovery, instructions and checkpoint succeeded. The checkpoint-window comparison returned 28 transactions across two pages and zero Inbox entries, with matching revision and checkpoint markers throughout. Explicit earlier-date probes also succeeded, including a nonempty transaction page. All nine MCP requests were read-only; no submissions were tested against production. Gemini's separate OAuth scope remains unverified.

## OAuth comparison scope repair — 16 November 2026

Gemini still returned comparison-read errors with status 403 after reconnecting. Live scope metadata confirmed that the latest Google client and owner consent included `transactions:read`, while the newly issued access and refresh tokens omitted it. The persisted `oauthResource.allowedScopes` still contained only `inbox:submit` and `offline_access`. The provider intersects requested scopes with this stored policy when issuing tokens; its default `insertOnly` resource seeding never updates existing rows when code configuration changes.

Set `resourceSeedMode: "merge"` so the configured MCP scope allowlist updates existing resources while preserving unrelated stored policy, such as token lifetimes, disabled status and signing settings. The OAuth integration tests now start with a legacy resource allowlist and verify authorization-code and refreshed token scopes, preserved resource settings, successful consented reads and denied reads without consent. The regression failed against the old config, reproducing the missing scope despite consent.

A verified production export was saved under ignored `private/backups/cloudflare/production-2026-11-16T14-08-28.845Z.sql*` before deployment. Existing issued access and refresh tokens retain their restricted scopes; the owner must reconnect after the repaired policy is deployed to obtain a new grant. Do not rewrite token scopes or bypass the resource verifier. Agent bearer-token smoke tests exercise a separate authentication path and cannot validate OAuth issuance.

Deployed Worker version `3ecb3299-42f8-42df-bbf5-c42b8a3ca09c` after 419 passing tests, type checks, lint, formatting and production build under Node 24. Live OAuth discovery returned 200 and the production resource row now includes all three configured scopes, verified at `2026-11-16T14:11:51.196Z`. This confirms policy synchronization; a fresh Gemini authorization remains necessary to validate the caller's replacement tokens end to end.
