# Private sign-in

Money Manager runs Better Auth 1.7.22 inside its existing Hono Cloudflare Worker. There is no separate auth service, Clerk, Cloudflare Access or Zero Trust requirement. Authentication and ledger records use separate tables in the same D1 database.

## Sign-in and registration

Only exact email addresses in `AUTH_ALLOWED_EMAILS` can access the full owner ledger. Cloud clients have a separate read-only portal managed in Settings → Client access; see [client portal](client-portal.md). Never add client addresses to the admin allowlist. The initial approved address is `sugusuganthan0000@gmail.com`. The allowlist is evaluated on every financial API request, including signed-cookie cache hits.

The sign-in page provides email address + **App password**, **Continue with Google**, and **Register**. Owner registration first verifies the approved identity through Google, then requires a dedicated Money Manager password before opening the ledger. This is not the user's Gmail password. Unverified Google identities and unapproved accounts cannot register. Approved portal clients can alternatively enroll with a single-use private invitation without using Google. Direct email/password sign-up is disabled; the separate invitation endpoint requires a valid, single-use token and has no email delivery dependency.

App passwords use Better Auth's salted scrypt hashing, with 12–128 characters. Passwords are never stored as plaintext or logged. Once enrolled, the same account can sign in through either method. Google sign-in remains available if the app password is forgotten; emailed password-reset and password-change screens are not part of this implementation.

The login and registration screens reuse the existing Card, Field, Input and Button components. They target desktop/laptop use, without persistent helper copy on the login screen. Form errors and unavailable/connection states remain visible when needed.

## Sessions and performance

- Sessions last seven days and refresh at most once daily.
- A signed, HttpOnly, Secure, SameSite=Lax cookie cache lasts at most 60 seconds. It contains auth identity/session metadata, not ledger records or provider tokens.
- Uncached lookups join session and user in one query. Ordinary requests do not call Google.
- Financial writes and full backup downloads bypass the cookie cache and recheck D1. A database-revoked session may continue reading for up to 60 seconds, but cannot write or export after revocation. Removing an address from the allowlist denies both reads and writes immediately on subsequent requests.
- Refreshed cookies are forwarded to the browser. Signing out clears cookies, revokes the database session and signals other tabs. A 401 removes the loaded app and returns to sign-in. Back/forward cache restoration rechecks access.
- The frontend checks session state once before mounting the ledger; it does not poll Google or repeat session requests for every page change.

Missing or invalid auth configuration denies API access. Request host and Origin must match `BETTER_AUTH_URL`. Approved identities are derived from verified Google claims and database sessions, never a caller-supplied identity header.

Public auth endpoints include Google OAuth start/callback, email/password sign-in, sign-out, session status, and token-protected client invitation redemption. Initial password enrollment requires an approved, fresh authenticated session and cannot replace an existing password. Auth requests have bounded bodies, persistent D1 rate limits and same-origin write checks. Email sign-in responses do not expose Better Auth's session token to frontend JavaScript.

Static application code, fonts, icons and the sign-in screen are public assets. All ledger data and mutations are behind server authentication. Public static assets can be served without Worker execution; `/api` and `/api/*` always invoke the Worker. CSP, no-referrer and anti-framing headers protect the app. Dynamic auth/ledger responses use `Cache-Control: no-store`.

## Google OAuth setup

Create a **Web application** OAuth client in [Google Auth Platform](https://console.cloud.google.com/auth/clients). Use only the default identity scopes: openid, email and profile. Do not add Gmail mailbox permissions.

Authorized JavaScript origins:

```text
https://money-manager.meegonemad.qzz.io
```

Authorized redirect URIs:

```text
https://money-manager.meegonemad.qzz.io/api/auth/callback/google
```

Google exempts identity-only sign-in (`openid`, `email`, `profile`) from the usual test-user list and seven-day authorization restrictions. The app's admin allowlist and client grants still apply independently. See [Google audience rules](https://support.google.com/cloud/answer/15549945?hl=en).

## Configuration and migrations

`wrangler.jsonc` defines the live canonical URL and email allowlist. The laptop-only `local` environment uses separate test credentials. Store these three values as secrets on the live Worker:

```text
BETTER_AUTH_SECRET       random secret of at least 32 characters
GOOGLE_CLIENT_ID         Web application client ID
GOOGLE_CLIENT_SECRET     corresponding client secret
```

Use Wrangler's secret input or a protected, ignored bulk-secret file. Do not put real credentials in source, frontend `VITE_*` variables, logs, issue text or CI output. `.env.cloudflare.example` contains only empty placeholders for generated types.

`AUTH_DB` is a second binding to the **same database** as `DB`. It exists to maintain separate auth migration history, not to provision another database or service. Auth migrations live under `server/auth/migrations` and use `auth_migrations`; ledger migrations retain their original path/history.

```bash
# Local D1 auth schema
npm run cloud:auth:migrate:local

# Production, when a new auth migration is needed
npx wrangler d1 migrations apply AUTH_DB --remote
```

Do not run migrations inside request handlers. Apply them before deploying the corresponding code. Auth schema tests compare the applied schema with Better Auth's migration planner. The initial schema generator refuses to overwrite its output; add forward migrations when changing an installed schema.

The password enrollment flag is server-controlled and updated by database triggers in the same write as credential creation. API clients cannot mark themselves enrolled. Full D1 backups preserve all auth tables and migration history; ledger JSON backup/restore does not contain or replace auth records. Provider tokens in the account table are encrypted with the environment's Better Auth secret. Restoring a backup without its corresponding auth secret requires fresh sign-in.

## Verification and rollout

```bash
npm run typecheck
npm run lint
npm run test:cloud
npm run test:db
npm run test:frontend -- --maxWorkers=2
npm run cloud:dry-run
```

Workers tests use signed test Google ID tokens and mock Google's token/certificate endpoints. They verify approved/unapproved/unverified identities, OAuth state replay, changed provider email, session tampering, expiry, revocation, zero database reads for cached session checks, fresh write/export checks, logout and rate limiting. Tests also exercise real password enrollment and sign-in inside the Workers runtime. No test credentials or test-only auth bypasses are deployed.

The owner confirmed successful staging registration, dedicated app-password creation, Google sign-in and app-password sign-in on 12 November 2026. The deployed password-hashing smoke test also returned the expected credential rejection without a CPU-limit error. These checks are functional verification, not a latency benchmark. The owner confirmed the real signed-in production ledger on 13 November 2026. Staging is now retired; production deploys directly from `main` after local and automated checks. No paid plan is enabled by this setup; free-tier CPU and database quotas still apply, including password hashing work.

References: [Better Auth Cloudflare guide](https://better-auth.com/docs/guides/cloudflare), [Google provider](https://better-auth.com/docs/authentication/google), [password authentication](https://better-auth.com/docs/authentication/email-password), [session cache tradeoffs](https://better-auth.com/docs/concepts/session-management).

The retired staging OAuth origin and callback can be removed from the Google OAuth client in Google Cloud Console. Keep the production origin and callback above. This optional cleanup does not affect the live sign-in flow.

On 13 November 2026 the canonical origin changed to `https://money-manager.meegonemad.qzz.io`. The old workers.dev browser entry redirects to it before mounting auth. API requests on the old origin remain denied. Existing credentials and D1 records are retained; cookies are host-scoped, so sign in again on the new hostname using the existing account. The owner added the new Google origin and callback; the old Google entries may remain during the transition.
