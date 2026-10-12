# Inbox from Google Sheets

AI prepares email transactions in the published sheet. In Inbox, click **Sync from Sheets** to fetch its current CSV through the app server. No Apps Script sender, ingestion token or publicly writable ingestion endpoint is needed. The app works locally with this public sheet too.

The source URL is configured as `INBOX_SHEET_URL` in `.env`. Restart the API after changing it. Apply local migrations with `npm run db:migrate:local`.

Use headers `Date, Amount, Account, Debit/Credit, Narration` in any order. The existing `Bank Name`, `Type` and `Party Name` headers are also supported as aliases. Dates must be DD-MM-YYYY, amounts numeric rupees with at most two decimal places, and Account must exactly match one active app account. Debit/Credit is case insensitive. Dates must be valid, not future dates in India, and not earlier than the account opening date. Blank rows are ignored; imports are limited to 100 entries and 64 KiB. Any invalid row rejects the whole import.

`POST /api/inbox/sync` with an application/json body `{}` returns `{ imported: number, alreadyImported: boolean }`. The previous `/api/inbox/ingest` push route has been retired. Sync is manual in this version; no background schedule is installed.

A hash of each successfully imported sheet snapshot prevents an unchanged sheet from being imported again, including after its entries are approved or discarded. Receipts contain hashes only. This is snapshot tracking, not transaction deduplication: editing or appending to an already imported sheet produces a new snapshot and can import its existing rows again. The AI should replace the sheet with the next day's entries as agreed. Sync before the next replacement so entries are captured.

Pending Inbox entries never affect balances. Review uses the existing transaction form, including transfers and splits, with editable prefills. Source narration is only an empty description field's placeholder. Descriptions are optional; only your typed description enters the posted ledger, and leaving it blank stores an empty description. Approval removes the pending hint atomically. Discard removes the entry without posting anything. User handles matching bank transfer alerts manually.

Ledger backups exclude pending Inbox entries and sync receipts. Restoring a ledger clears pending entries but retains receipts in the current database, so a previously synced snapshot does not reappear. A new database has no sync history. Hosting and authentication remain separate work; this change does not deploy the app.

**Clear all** removes every pending Inbox entry, including entries hidden by filters, and resets all sheet sync receipts after confirmation. The same sheet can then be synced again. Approved ledger transactions remain; syncing the sheet again can bring back rows already approved. Clearing also works when Inbox is empty. The API resets entries and receipts together in one atomic transaction via `DELETE /api/inbox`.
