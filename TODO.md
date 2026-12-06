# Money Manager — To-Do

Pending tasks across the Money Manager web/Worker app and `SMS Companion/` Android app.

Context:

- [ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter](docs/adr-0001-direct-ingest-and-prefilter.md)
- [ADR-0002: Live Inbox Classification & Provider Configuration](docs/adr-0002-live-inbox-classification.md)

- [x] **Live Level-A Auto-Inbox (Phase 2):**
  - [x] Add regex OTP/promo pre-filter (0 AI requests for obvious OTPs)
  - [x] Add one-shot Worker classification with a configurable OpenAI-compatible provider, Inbox review, and a 22:00 IST backup sweep for pending alerts.

- [x] **Burst & Slow-LLM Live Classification Resilience (Phase 3)**
  - [x] Run live classification in Cloudflare Queues, with a separate job per alert and a 90-second provider timeout.
  - [x] Serialize queued classifications and retry stale comparisons against current Inbox and ledger data.
