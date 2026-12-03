# Money Manager — To-Do

Pending tasks across the Money Manager web/Worker app and `SMS Companion/` Android app.

Context: [ADR-0001: Direct Raw Ingestion & In-Worker Pre-Filter](docs/adr-0001-direct-ingest-and-prefilter.md)

- [ ] **Live Level-A Auto-Inbox (Phase 2):**
  - [x] Add regex OTP/promo pre-filter (0 AI requests for obvious OTPs)
  - [ ] Add 1-shot in-Worker LLM classifier (`ctx.waitUntil`) using OpenAI-compatible Nemotron API → stage to Inbox via `submitInboxEntries` + `ackRawEvents` (keeping 22:00 IST task as backup sweep)
