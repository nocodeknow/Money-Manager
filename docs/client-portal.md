# Client portal

The cloud app supports a single owner role and read-only clients. `AUTH_ALLOWED_EMAILS` remains the admin allowlist. Never add clients there: those addresses have full owner access. Manage clients in **Settings → Client access** instead. Local Node hosting remains an owner-only tool; it does not serve client APIs.

## Owner workflow

1. Create a client with their exact email address and name. Assign exactly one **person** ledger. Accounts and categories cannot be assigned. The single ledger selector replaces the previous list of assignment checkboxes, and the server rejects saves with zero or multiple ledgers.
2. Choose Google, email/password, or both. Save. An enabled Google client can immediately sign in with the matching verified Google identity at the normal app address.
3. For email/password, create a registration/reset link and copy it to the client through a private channel you trust for that email address. No outgoing email service is configured. Possession of this link authorizes setting a password for the assigned email, so deliver it only to the intended recipient. The client does not need a Google account. Links expire after 24 hours, work once, and are replaced by the next generated link.
4. To reset a password, create a new link. Redemption replaces the password and revokes existing sessions. The admin never sees the password.
5. Saving any client changes revokes their sessions and outstanding invitations. Suspend access by clearing **Access enabled**, change the assigned ledger, sign out all devices, or remove client access entirely. Removing access preserves financial entries and the existing auth account; re-adding the same email can reuse its account.

Email addresses on existing clients cannot be edited. Remove the old client and create a new one for a different address. If ledger deletion or restore removes an assignment, the client sees an empty portal until you assign their ledger again. Existing records with several assignments require you to choose one ledger before saving; assignments are never silently discarded. Google/password accounts for the exact same verified email link to one Better Auth identity; only Google is a trusted linking provider. Changing allowed methods revokes existing sessions before the next sign-in.

## Data shown

The approved client statement uses the Money Manager logo, compact balance card, icon-only sign-out, and System/Dark/Light theme control (System by default). Entries are grouped by date, oldest first, with Description, Amount, and Balance columns. Dates read “16th Oct 2026”; currency displays rounded whole rupees while stored values retain paise. Opening balance is the first entry, with the same row styling. Balances keep signs in neutral text: negative means the client owes the owner; positive means the owner owes the client. The summary card also explicitly labels “You owe”, “You are owed”, or “Settled up”. Amount colors retain the client perspective. Search, All time/7 Days/15 Days/Custom filters, and progressive row loading are available. The view opens on All time and refreshes on returning to the tab. It is read-only and displays only the assigned ledger, without owner selectors, transaction editing, categories, or counterparties. This interface is the approved baseline; the earlier design brief is historical.

As requested by the owner, actual transaction descriptions are included in the API for entries touching the assigned ledger, for the statement interface. Internal notes remain omitted. Bank/account names, category names, counterparties, other split allocations, Inbox entries, edit history, and backups are never returned. The client API selects permitted person rows and their own journal lines directly; it never loads or filters the owner's full snapshot in the browser. Clients have no transaction detail or mutation endpoint.

Previously displayed information cannot be recalled from someone who has already read it. Suspension and session revocation deny subsequent requests immediately; client API checks bypass the owner's 60-second cookie cache. The portal replaces the owner interface at every browser path for a client identity. Server enforcement independently denies clients all owner APIs, agent management, and agent consent.

## Storage and restore

Migration `server/auth/migrations/0004_client_portal.sql` adds client records, ledger grants, and invitation redemption records to the existing D1 database. Passwords use Better Auth's password hash implementation and existing credential table. Only SHA-256 invitation hashes are stored; raw links appear once in the admin response and travel in a URL fragment and registration POST, outside server query strings. Registration has a persistent five-attempt-per-minute IP limit before hashing. D1 batches atomically claim invitations and change credentials.

Client assignments are separate from financial JSON backups. A full ledger JSON restore deletes the original ledger rows, which **clears client grants through foreign-key cascades**. Even if a restored ledger reuses an old ID, clients receive no access until the owner reviews and reassigns it. Full SQL backups include auth and portal tables. Restore/recovery procedures must preserve their foreign keys and dependencies.

## Rollout

Production auth migration `0004_client_portal.sql` was applied on 15 November 2026 before releasing the client portal code. A full SQL backup was restored and verified; rehearsing the migration on that restored copy preserved every existing table hash and passed foreign-key checks. Application releases use the GitHub delivery workflow. For subsequent deployments:

1. Run `npm run check` and `npm run cloud:dry-run`.
2. Take a full production SQL backup using the existing backup procedure.
3. Apply forward auth migrations with `npx wrangler d1 migrations apply AUTH_DB --remote`.
4. Deploy through the existing GitHub delivery workflow. No clients exist until the owner creates them.
5. Confirm owner access, then use synthetic client identities and ledgers to check each enabled sign-in method, assignments, suspension, and reset in production before inviting real clients.

The production Google project's live audience/branding settings have not been inspected as part of this implementation. Google sign-in continues using only basic identity scopes.

## Verification evidence

`npm run check` passed under Node 24: type checks, lint, formatting, frontend tests, database tests, cloud runtime tests, and production assets build. The deployment dry run also passed. Coverage includes client/owner separation, cross-party split redaction, query-parameter tampering, empty assignments, revocation, suspension, Google/password linking, disabled sign-in methods, password enrollment/reset, replaced/expired/replayed invitations, and unauthenticated management attempts. A separate test exercises concurrent invitation redemption.

The workspace default Node 23 runtime failed the existing Better Auth schema-introspection test (`stmt.columns is not a function`); the supported Node 24 runtime passed it. No browser visual walkthrough or live production sign-in was performed for this feature. Automated component tests exercise the admin assignment controls, invitation form, and client-only rendering boundary.
