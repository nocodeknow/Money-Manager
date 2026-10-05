# Inbox scope

Email AI writes a daily Google Sheet, replacing its previous rows. Money Manager pulls its public CSV server-side when the user clicks Sync from Sheets. The old authenticated push endpoint and Apps Script sender are retired. Supported column names, validation and snapshot tracking are documented in [Inbox setup](inbox.md).

Existing transaction forms handle editable review, income/expense/transfer/split and optional user narration. Imported references remain temporary hints. Approval posts atomically and removes the Inbox item; discard never changes balances. Other sources and background scheduling are deferred.

Verify CSV parsing, whole-import rejection, repeated snapshot handling, atomic approval, editable forms and discard in isolated test databases. Preserve the live local ledger with additive migrations only.
