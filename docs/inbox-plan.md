# Inbox scope

The Money Manager Inbox stages imported transaction hints for editable review, income/expense/transfer/split approval, and discard. Imported references remain temporary hints; approval posts atomically to the ledger and removes the Inbox item, while discard removes hints without affecting balances.

Two import methods are supported in **Settings → Import methods** (only one active at a time):

1. **Local JSON (Default)**: The agent writes UTF-8 JSON directly to `data/imports/money-manager-inbox.json` (or `INBOX_LOCAL_PATH`). The user clicks **Import local JSON** in Inbox to read and validate the configured file atomically.
2. **Google Sheets (Alternative)**: Email AI prepares a daily Google Sheet, replacing previous rows. Money Manager pulls its public CSV server-side when the user clicks **Sync from Sheets**. A snapshot hash prevents re-importing an unchanged sheet. The old authenticated push endpoint and Apps Script sender are retired.

Supported JSON and CSV structures, validation rules, and snapshot tracking are documented in [Inbox import methods](inbox.md). Other external sources and background scheduling remain deferred.

Verify JSON and CSV parsing, whole-import rejection, snapshot/atomic handling, editable forms, and discard in isolated test databases. Preserve the live local ledger with additive migrations only.
