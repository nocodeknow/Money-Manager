# ADR-0002: Live Inbox Classification & Provider Configuration

- **Date:** 2026-12-03
- **Status:** Accepted
- **Extends:** [ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter](adr-0001-direct-ingest-and-prefilter.md)

## Decisions

1. **Frontend-Configurable OpenAI-Compatible Provider:**
   - Provider settings live in the singleton `live_classification_settings` table (migration `0021_live_classification.sql`) and are managed from **Settings → Agent imports → Live classification** via `/api/agent-import/classifier/settings` and `/api/agent-import/classifier/test`.
   - API keys are encrypted at rest in D1 using AES-256-GCM with an HKDF key derived from `BETTER_AUTH_SECRET` and AAD bound to the normalized HTTPS `base_url`. Only a masked suffix (`••••XXXX`) is returned to the browser; changing `base_url` requires re-entering an API key.
   - Live classification is disabled by default and respects the **Pause agent imports** toggle (`agent_import_state.enabled`).

2. **Queued Classification with Deterministic Guards**
   - Newly staged `pending` rows from `/api/ingest/sms`, `/api/ingest/gmail-pubsub`, `/api/ingest/gmail-watch`, and `/api/ingest/webhook/:source` each produce a Cloudflare Queue message containing the raw event ID. The Worker consumes one message at a time with a 90-second provider timeout per alert.
   - Each call bundles active bank/wallet/gift-card account names, the latest valid `checkpointDate`, all pending Inbox entries, and up to 100 posted ledger transactions from the last 14 days.
   - [`classifyRawEvent`](../server/api/live-classification.ts) acquires an atomic two-minute `classifier_lease` on `raw_ingest_events` and stages accepted transactions via [`importAgentInbox`](../server/api/agent-import.ts) with `source = 'raw:' || alert.source`, `reviewed` revision/checkpoint validation, and durable `(source, source_id)` and `bankReference` receipts.
   - If the Inbox, ledger or checkpoint changes before the result is saved, the consumer retries the job with newly read comparison data. An active lease from manual catch-up or a prior delivery delays the job until it can safely try again. The hourly cron re-enqueues up to 100 unattempted alerts or alerts with expired leases to recover interrupted handoffs.
   - Confirmed duplicates (matching `bankReference`, account, direction, date, and amount against Inbox or the 14-day ledger window) and non-transactions are marked `ignored`. Unclear alerts, provider errors, and unmatched transactions dated on or before `checkpointDate` remain `pending` for manual review or the 22:00 IST MCP backup sweep.

3. **Cloudflare Worker Fetch & Router Compatibility:**
   - Outbound provider requests in [`requestClassificationCompletion`](../server/api/classifier-provider.ts) use `redirect: "manual"` (because Cloudflare Workers `workerd` throws `TypeError` on `redirect: "error"`) and reject `3xx` redirects explicitly without forwarding the `Authorization` header.
   - Requests explicitly set `stream: false` and `Accept: "application/json"`, with an SSE (`text/event-stream`) fallback parser for routers/proxies (such as 9Router) that stream `data:` chunks, sanitized provider error extraction, and prediction normalization (`<think>` tag stripping and empty/`null` `bankReference` removal).

4. **Inbox Activity View & Manual Catch-Up:**
   - **Inbox → Classification activity** (`/api/agent-import/classifier/activity` and `/api/agent-import/classifier/run`) shows pending, processed and ignored raw events, the latest classification result and **Classify pending now**. Manual catch-up handles one pending alert per request with the same 90-second provider timeout as the queue.

## Queue rollout and limits

Provision `money-manager-classification` in the production Cloudflare account before deploying the Worker with its queue binding. Run `npx wrangler queues create money-manager-classification` with production account access. The local Wrangler environment uses a separate simulated queue.

Queue retries are bounded. Jobs that exhaust their retries, provider failures and ambiguous alerts remain available in Classification activity or for the 22:00 IST backup sweep. The connection test allows up to 20 seconds for the provider.
