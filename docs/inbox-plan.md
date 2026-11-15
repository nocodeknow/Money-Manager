# Inbox scope

The Money Manager Inbox stages imported transaction hints for editable review, income/expense/transfer/split approval, and discard. Imported references remain temporary hints; approval posts atomically to the ledger and removes the Inbox item, while discard removes hints without affecting balances.

The default method is **Agent import**, described in [Agent imports](agent-import.md). It receives authenticated, deduplicated deliveries from the externally scheduled Gemini agent.

Two manual fallback methods are also supported in **Settings → Import methods** (one manual method active at a time, independent of Agent import):

1. **JSON upload**: The agent prepares a JSON file. The user clicks **Choose JSON file** in Inbox to upload and validate it atomically. Server filesystem imports are not supported.
2. **Google Sheets (Alternative)**: Email AI prepares a daily Google Sheet, replacing previous rows. Money Manager pulls its public CSV server-side when the user clicks **Sync from Sheets**. A snapshot hash prevents re-importing an unchanged sheet. The old authenticated push endpoint and Apps Script sender are retired.

Supported JSON and CSV structures, validation rules, and snapshot tracking are documented in [Inbox import methods](inbox.md). Direct mailbox ingestion, app-side parsing and agent hosting/scheduling remain outside this phase.

Verify JSON and CSV parsing, whole-import rejection, snapshot/atomic handling, editable forms, and discard in isolated test databases. Preserve the hosted ledger with additive migrations only.
