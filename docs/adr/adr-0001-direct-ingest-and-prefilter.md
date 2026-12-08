# ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter

- **Date:** 2026-12-03
- **Status:** Accepted

## Decisions

1. **Direct D1 Staging & Legacy Mail Retirement:**
   - Transaction alerts stage directly into `raw_ingest_events` via Gmail Pub/Sub (`/api/ingest/gmail-pubsub`) and the Android `SMS Companion/` app (`/api/ingest/sms`), authenticated by a shared `INGEST_WEBHOOK_SECRET`.
   - Retired `cloud-mail-personal` Worker, Cloudflare Email Routing (`agent@ai.meegonemad.qzz.io`), Gmail forwarding, and `personal-mail` MCP.
   - `SMS Companion/` lives inside the `Money Manager` monorepo.

2. **In-Worker Regex Pre-Filter over Gmail Label Filtering:**
   - Irrelevant alerts (OTPs/NetBanking security notices, declined card txns, bank maintenance/scam advisories, payment reminders/eKYC/insurance promos, Flipkart delivery/delay updates, HDFC e-mandate registrations) are classified and inserted directly as `status = 'ignored'` in [`server/api/raw-ingest.ts`](../server/api/raw-ingest.ts).
   - **Rationale:** Gmail filter syntax lacks real regexes, has tight length limits, and silently drops false positives; in-Worker filtering covers both `gmail` and `sms`, is unit-tested, costs 0 AI calls, and keeps an auditable `ignored` row.
   - **Explicit keep:** Flipkart `Order Placed` emails stay `pending` so the LLM classifier can reconcile gift-card spends alongside bank/wallet alerts.
