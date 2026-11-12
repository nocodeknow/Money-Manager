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
- [ ] Configure production Worker authentication secrets and Google callback URL.
- [ ] Connect and verify production delivery through the Cloudflare GitHub App.
- [ ] Enable the protected production route, verify sign-in and the signed-in ledger, then tell the owner to use production.

Production database: `money-manager-production`. Private migration artifacts are in the ignored `private/cloudflare/2026-11-12T18-13-20.485Z/` directory. Do not commit financial exports. Production data is imported, but production access is not yet enabled. Until access verification is complete, keep local financial edits paused.

Future code deployments must preserve D1 data. Never rerun the initial full SQL import on the active production database.
