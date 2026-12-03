# Money Manager — To-Do

Pending tasks across the Money Manager web/Worker app and `SMS Companion/` Android app.

- [ ] **Live Level-A Auto-Inbox (Phase 2):**
  - [ ] Add regex OTP/promo pre-filter (0 AI requests for obvious OTPs)
  - [ ] Add 1-shot in-Worker LLM classifier (`ctx.waitUntil`) using OpenAI-compatible Nemotron API → stage to Inbox via `submitInboxEntries` + `ackRawEvents` (keeping 22:00 IST task as backup sweep)
