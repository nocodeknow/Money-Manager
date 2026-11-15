# Agent imports — Phase 1

Agent import is the default automated delivery method for the hosted app. A cloud agent reads transaction alerts on its own schedule and calls `submit_inbox_entries` through the hosted MCP endpoint at `/api/agent/mcp`. The underlying `POST /api/agent/inbox` endpoint remains available for clients that use direct HTTP. Accepted entries use the existing Inbox review and atomic approval path. They do not affect balances until approved. The app does not schedule Gemini, fetch mail or parse raw messages in this phase.

[Gemini setup and agent instructions](../integrations/GEMINI_INBOX_AGENT.md) contain the request/receipt contract, scheduling/checkpoint rules, retries and account mapping requirements.

## Settings and permissions

**Settings → Import methods** puts Agent import first and enables it by default. It is inactive until the owner creates a credential and configures their runner. The existing manual JSON/Sheets preference is preserved. Pausing agent delivery or changing a manual method does not change the other.

The owner can create named credentials (maximum 10 active), pause/resume delivery and revoke individual credentials. Manual tokens contain 256 random secret bits, are shown only on creation and are stored only as SHA-256 digests. Authentication compares fixed-size digests in constant time and checks the credential owner's current approved-email allowlist membership. Signing out of the browser does not stop scheduled agents. Revocation and pause are rechecked inside the atomic import batch.

Only the exact cloud `POST /api/agent/inbox` and `/api/agent/mcp` ingestion adapters accept a bearer token. Browser sessions alone cannot ingest through it. Agent tokens can read ingestion instructions, the reconciliation checkpoint date and account names, but cannot read balances or transactions, approve, discard, restore, configure the app or create more tokens. Management routes require fresh approved browser sessions and retain the app's same-origin write checks. Canonical-host checks, bounded bodies and JSON content-type checks remain in force. Authenticated agent requests are limited to 30/minute/credential; responses are not cached. No credentials or financial payloads are logged.

Management routes:

- `GET /api/agent-import/settings`: enabled status, active credential metadata, last successful check, last batch containing new entries and last import error. No token or digest is returned.
- `PUT /api/agent-import/settings` with `{"enabled":true}` or `false`.
- `POST /api/agent-import/credentials` with `{"name":"Gemini agent"}`: one-time token and credential metadata.
- `DELETE /api/agent-import/credentials/:id`: revoke, including if the remote runner is unavailable.

The app reports successful delivery/check times, not mailbox coverage. An empty submission means the runner reports a completed check; Money Manager cannot independently verify whether mailbox retrieval succeeded. Last import error is cleared by a successful check; network errors before the app receives a request remain the runner's responsibility.

## Remote MCP

The SDK-backed endpoint `/api/agent/mcp` uses stateless Streamable HTTP with JSON responses. Each request gets a fresh server/transport; no connections or sessions live in module-level state. The transport is closed after each response. GET/SSE subscriptions and session DELETE return 405.

Gemini can connect with only the URL: leave Client ID and secret blank. The Better Auth OAuth Provider supports public discovery, Dynamic Client Registration, S256 PKCE authorization code exchange, owner consent, opaque access tokens, refresh and token revocation. Registration accepts only Google's documented HTTPS callback hosts and `/r/` or `/a/` paths; later authorization uses exact registered redirect URI matching. Only `inbox:submit` and `offline_access` are available; client credentials grants, general ledger scopes and public administration endpoints are disabled. A signed consent query is verified before displaying the client and callback host. The existing sign-in flow returns to that consent page without loading the ledger.

Discovery is served at the standard root/issuer-inserted `.well-known` paths. MCP 401 challenges link to protected-resource metadata. Access tokens must be active, bound to this MCP resource, scoped for Inbox submission and owned by a currently verified/approved user. Access tokens expire after an hour; the library rotates refresh tokens and supports a rolling 90-day refresh lifetime. Clients must retain the replacement refresh token. A stable client/owner mapping to Settings credentials makes manual revocation effective across refreshes. A revoked client must create a fresh connection. Named bearer-token credentials remain available for other clients.

OAuth tables are added by auth migration `0003_agent_oauth.sql`; the ledger and Inbox schema are unchanged by this OAuth adapter. Ordinary browser financial requests do not initialize the provider, preserving the existing session-cache query behavior. Public OAuth routes are limited to authorize/register/token/consent/revoke plus metadata; client/admin/introspection/internal verification endpoints are not exposed.

Three tools are exposed: read-only `how_to_instructions` returns brief ingestion rules, the latest valid reconciliation cutoff as `checkpointDate`, a schema-checked example and exact active bank/wallet/gift-card names; read-only `get_checkpoint` returns only `{date}` (nullable); `submit_inbox_entries` stages extracted alerts. The prompt requires transaction dates strictly after the cutoff, excluding the checkpoint day regardless of email arrival time, and a fresh cutoff check before submission. With no valid checkpoint it asks the owner for a start date. Invalidated checkpoints are ignored. This reconciliation cutoff is separate from the agent's durable mailbox cursor. These are agent collection rules; the shared submission validation, manual imports and existing duplicate receipts are unchanged. The submission tool's input/output schemas reuse the import contract, and both adapters call the same delivery/receipt/error logic. The tool returns structured receipts plus JSON text for compatibility. Expected execution failures return `isError: true` with a status/message; SDK argument validation may return plain text. Authentication, pause, revocation and per-credential rate limiting are enforced on every request outside the MCP tool. Browser cookies cannot authorize this endpoint. MCP protocol exchanges also count toward the 30 requests/minute limit.

The MCP envelope is bounded to 72 KiB, with normalized tool arguments still limited to 64 KiB. Server/tool descriptions and annotations explain the review-only effect and stable source-ID/retry requirements. Only ledger names and the current valid reconciliation date are exposed as metadata; balances, transactions, approval, deletion, resources and protocol prompts are not exposed. Apply both the Phase 1 ledger migration and the new auth migration before release.

## Integrity and compatibility

Agent receipts are keyed by stable `(source, source ID)` across all credentials. A canonical fingerprint covers the submitted transaction fields. Exact retries return durable per-entry receipts; changed content against the same identity returns a conflict (HTTP 409 or an MCP tool error with status 409). A batch containing invalid entries or a conflict is rejected as a whole. A database trigger catches conflicting concurrent requests, and receipt creation plus Inbox insertion commit in one D1 batch. The import uses JSON-bound set operations to avoid per-entry query/parameter-limit growth for 100-entry batches.

Retries of known entries do not revalidate current account state: an account may have been archived after a successful delivery. New entries use the existing account/date/amount validation. Approval/discard, Inbox clearing and ledger restore do not delete agent receipts. Inbox IDs retained by receipts have no foreign keys to deletable Inbox or ledger rows. Agent source IDs are never synthesized from amount/date. Separate email/SMS alerts and manual imports can still describe the same financial event; this phase does not reconcile those automatically.

The legacy `local-json` preference identifier continues to mean manual JSON upload. The old filesystem import is not reintroduced. Existing Sheets snapshot receipts and manual JSON behavior remain unchanged. A ledger JSON backup omits agent settings, credentials and receipts, as it already omits pending Inbox data. A full database backup includes the new tables. Restoring a full older database can rewind receipt history; coordinate the runner's checkpoint if disaster recovery requires that.

## Release

Migration `0015_agent_inbox_imports.sql` only adds three agent tables, their identity guard and the default state. It does not modify existing manual preferences, pending entries, auth tables or ledger rows. Apply it deliberately **before** releasing code that uses the new tables. No migration runs inside a request handler.

Auth migration `0003_agent_oauth.sql` adds the OAuth provider tables and indexes. Apply it to the shared database using the existing `AUTH_DB` migration history, alongside ledger migration `0015` through `DB`, before releasing OAuth code.

Follow [GitHub delivery](github.md): verify a full production export, rehearse migration against a private restored copy, then apply the forward-compatible migration and release the code. The independent off-host backup schedule remains deferred by the owner; this schema change is a reminder to revisit that open task, not a request to block release on a new storage choice. Keep private exports out of version control.

After deployment, connect Gemini by URL using the linked instructions, leaving its optional client credentials blank. Verify a small real delivery, an identical retry (zero new entries), and ordinary Inbox review. Do not disable the existing automation until Gemini delivery is confirmed. No production token is embedded in this feature or its docs.

## Maintained instructions

Point the schedule at `how_to_instructions` before every run. Its rules live in `server/api/agent-instructions.ts`, so future rule changes require a server release but no agent skill edits. The cutoff and ledger footnotes update immediately from the latest valid reconciliation checkpoint and active bank/wallet/gift-card names on each call; archived accounts, cash, other assets, people and categories are excluded. No balances or transactions are read. The instruction fetch uses the existing authorized MCP connection and does not mark a mailbox check successful. No new migration or OAuth grant is required.
