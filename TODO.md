# Money Manager — To-Do

Pending tasks across the Money Manager web/Worker app and `SMS Companion/` Android app.

Context:

- [ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter](docs/adr-0001-direct-ingest-and-prefilter.md)
- [ADR-0002: Live Inbox Classification & Provider Configuration](docs/adr-0002-live-inbox-classification.md)

- [x] **Live Level-A Auto-Inbox (Phase 2):**
  - [x] Add regex OTP/promo pre-filter (0 AI requests for obvious OTPs)
  - [x] Add one-shot Worker classification with a configurable OpenAI-compatible provider, Inbox review, and a 22:00 IST backup sweep for pending alerts.

- [ ] **Burst & Slow-LLM Live Classification Resilience (Phase 3):**
  - [ ] Decouple live classification from Cloudflare's 30-second `ctx.waitUntil` cap (e.g., via Cloudflare Workflows / Queues or hourly Cron retries with a longer timeout) so 3–4+ alerts in a single sync batch and slower (>20–30s) open-source LLMs complete without timing out.
  - [ ] Serialize or auto-retry overlapping live classifications across concurrent Pub/Sub or SMS deliveries so an `inboxRevision` `409` conflict automatically re-compares against the updated Inbox instead of leaving the later alert `pending` until the next sweep.
