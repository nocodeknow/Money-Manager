# ADR-0002: Live Inbox Classification & Provider Configuration

- **Date:** 2026-12-03
- **Status:** Accepted
- **Extends:** [ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter](adr-0001-direct-ingest-and-prefilter.md)

## Decisions

1. **Frontend-Configurable OpenAI-Compatible Provider:**
   - Provider settings live in the singleton `live_classification_settings` table (migration `0021_live_classification.sql`) and are managed from **Settings → Agent imports → Live classification** via `/api/agent-import/classifier/settings` and `/api/agent-import/classifier/test`.
   - API keys are encrypted at rest in D1 using AES-256-GCM with an HKDF key derived from `BETTER_AUTH_SECRET` and AAD bound to the normalized HTTPS `base_url`. Only a masked suffix (`••••XXXX`) is returned to the browser; changing `base_url` requires re-entering an API key.
   - Live classification is disabled by default and respects the **Pause agent imports** toggle (`agent_import_state.enabled`).

2. **One-Shot In-Worker Classification with Deterministic Guards:**
   - Newly staged `pending` rows from `/api/ingest/sms`, `/api/ingest/gmail-pubsub`, `/api/ingest/gmail-watch`, and `/api/ingest/webhook/:source` trigger [`classifyRawEvent`](../server/api/live-classification.ts) sequentially inside `ctx.waitUntil(...)`.
   - Each call bundles active bank/wallet/gift-card account names, the latest valid `checkpointDate`, all pending Inbox entries, and up to 100 posted ledger transactions from the last 14 days.
   - [`classifyRawEvent`](../server/api/live-classification.ts) acquires an atomic 60-second `classifier_lease` on `raw_ingest_events` and stages accepted transactions via [`importAgentInbox`](../server/api/agent-import.ts) with `source = 'raw:' || alert.source`, `reviewed` revision/checkpoint validation, and durable `(source, source_id)` + `bankReference` receipts.
   - Confirmed duplicates (matching `bankReference`, account, direction, date, and amount against Inbox or the 14-day ledger window) and non-transactions are marked `ignored`. Unclear alerts, provider errors, and unmatched transactions dated on or before `checkpointDate` remain `pending` for manual review or the 22:00 IST MCP backup sweep.

3. **Cloudflare Worker Fetch & Router Compatibility:**
   - Outbound provider requests in [`requestClassificationCompletion`](../server/api/classifier-provider.ts) use `redirect: "manual"` (because Cloudflare Workers `workerd` throws `TypeError` on `redirect: "error"`) and reject `3xx` redirects explicitly without forwarding the `Authorization` header.
   - Requests explicitly set `stream: false` and `Accept: "application/json"`, with an SSE (`text/event-stream`) fallback parser for routers/proxies (such as 9Router) that stream `data:` chunks, sanitized provider error extraction, and prediction normalization (`<think>` tag stripping and empty/`null` `bankReference` removal).

4. **Inbox Activity View & Manual Catch-Up:**
   - **Inbox → Classification activity** (`/api/agent-import/classifier/activity` and `/api/agent-import/classifier/run`) surfaces `pending` and `processed` raw events, the latest classification status/error, and **Classify pending now** (2 pending events per request).

## Known Tradeoffs & Follow-Up (Phase 3)

- **30-second `ctx.waitUntil` window & 20-second request timeout:** All `pending` alerts collected in one Gmail sync share a single 30-second post-response `ctx.waitUntil` window, and each provider call times out at 20 seconds. A batch of 3–4+ alerts or a slow (>20–30s) LLM leaves remaining alerts `pending` until **Classify pending now** or the 22:00 IST sweep.
- **Concurrent notification races:** Separate Pub/Sub or SMS deliveries arriving seconds apart execute in independent Worker invocations; if two overlap and the first updates `inboxRevision`, the second fails the `409` `reviewed` guard rather than staging blindly, leaving the second alert `pending`.
- Both limitations are tracked for Phase 3 in [`TODO.md`](../TODO.md).
