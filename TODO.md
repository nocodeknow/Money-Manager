# Money Manager — To-Do

Pending tasks across the Money Manager web/Worker app and `SMS Companion/` Android app.

Context: [ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter](docs/adr-0001-direct-ingest-and-prefilter.md)

- [x] **Live Level-A Auto-Inbox (Phase 2):**
  - [x] Add regex OTP/promo pre-filter (0 AI requests for obvious OTPs)
  - [x] Add one-shot Worker classification with a configurable OpenAI-compatible provider, Inbox review, and a 22:00 IST backup sweep for pending alerts.
