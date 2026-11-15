# Inbox import methods

The default automated method is **Agent import**: a scheduled cloud agent pushes entries directly into Inbox. See [Agent imports](agent-import.md) and the [Gemini setup instructions](../integrations/GEMINI_INBOX_AGENT.md).

In **Settings → Import methods**, enable JSON upload, Google Sheets, or neither as a manual fallback. Only one manual method can be active; agent delivery is independent. Preferences are stored in the hosted database and shared across browsers. Turning a method off preserves its configuration, pending entries, and receipts.

## JSON upload

The agent prepares a UTF-8 JSON file. Click **Choose JSON file** in Inbox to upload it to the hosted app. There is no server filesystem import or background polling.

```json
{
  "version": 1,
  "entries": [
    {
      "id": "email-message-123:transaction-1",
      "date": "2026-10-21",
      "amount": 450.5,
      "account": "HDFC",
      "direction": "debit",
      "narration": "Payment to grocery store"
    }
  ]
}
```

IDs are nonempty strings of at most 200 characters for the agent’s bookkeeping; the app does not check their uniqueness. Other fields follow existing Inbox validation: ISO calendar dates between the account opening date and today in India, positive numeric rupee amounts with at most two decimal places, exact active account names, lowercase `debit`/`credit`, and narration up to 500 characters. No additional fields are accepted. Each file supports at most 100 entries and 64 KiB. Empty files use `{"version":1,"entries":[]}`.

Each upload imports every entry as supplied, including repeated IDs, previously imported entries, and changed entries. The app does not deduplicate JSON uploads or track JSON upload history. All rows are validated and saved atomically. The AI agent is responsible for removing successfully imported entries before the next import. Ledger JSON backups exclude import preferences; full SQLite backups include them.

The app never modifies the uploaded file. Remove successfully imported entries before uploading it again.

`GET /api/import-settings` returns `{enabledMethods, sheetsConfigured}`. `PUT /api/import-settings` accepts `{enabledMethods: []}`, `{enabledMethods: ["local-json"]}`, or `{enabledMethods: ["google-sheets"]}`. `POST /api/inbox/sync` accepts the JSON envelope for uploads or dispatches to Google Sheets and reports `{imported, alreadyImported}`; an empty upload reports zero imports.

## Google Sheets

AI prepares email transactions in the published sheet. In Inbox, click **Sync from Sheets** to fetch its current CSV through the app server. No Apps Script sender, ingestion token or publicly writable ingestion endpoint is needed.

The source URL is configured as `INBOX_SHEET_URL` in the hosted Worker configuration.

Use headers `Date, Amount, Account, Debit/Credit, Narration` in any order. The existing `Bank Name`, `Type` and `Party Name` headers are also supported as aliases. Dates must be DD-MM-YYYY, amounts numeric rupees with at most two decimal places, and Account must exactly match one active app account. Debit/Credit is case insensitive. Dates must be valid, not future dates in India, and not earlier than the account opening date. Blank rows are ignored; imports are limited to 100 entries and 64 KiB. Any invalid row rejects the whole import.

With Google Sheets enabled, `POST /api/inbox/sync` with an application/json body `{}` returns `{ imported: number, alreadyImported: boolean }`. The previous `/api/inbox/ingest` push route has been retired. Sync is manual in this version; no background schedule is installed.

A hash of each successfully imported sheet snapshot prevents an unchanged sheet from being imported again, including after its entries are approved or discarded. Receipts contain hashes only. This is snapshot tracking, not transaction deduplication: editing or appending to an already imported sheet produces a new snapshot and can import its existing rows again. The AI should replace the sheet with the next day's entries as agreed. Sync before the next replacement so entries are captured.

Pending Inbox entries never affect balances. Review uses the existing transaction form, including transfers and splits, with editable prefills. Source narration is only an empty description field's placeholder. Descriptions are optional; only your typed description enters the posted ledger, and leaving it blank stores an empty description. Approval removes the pending hint atomically. Discard removes the entry without posting anything. User handles matching bank transfer alerts manually.

Ledger backups exclude pending Inbox entries and sync receipts. Restoring a ledger clears pending entries but retains receipts in the current database, so a previously synced snapshot does not reappear. A new database has no sync history.

**Clear all** removes every pending Inbox entry, including entries hidden by filters, and resets all sheet sync receipts after confirmation. Agent delivery receipts are retained, so an agent retry cannot bring cleared entries back. The same sheet can then be synced again. Approved ledger transactions remain; syncing the sheet again can bring back rows already approved. Clearing also works when Inbox is empty. The API resets entries and receipts together in one atomic transaction via `DELETE /api/inbox`.

JSON upload has no import history to reset.

The stored method identifier `local-json` is retained for compatibility with existing preferences; it now always means JSON upload.
