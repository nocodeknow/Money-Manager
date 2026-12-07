# Review Inbox

In **Settings → Agent imports**, connect an agent through the MCP server URL, create an optional token credential, or configure live classification. See [agent setup and delivery](agent-import.md).

Agent delivery creates pending Inbox entries without changing balances. Review each entry using the transaction form, then approve it as an expense, income, transfer or split, or discard it. Refresh Inbox to load recent deliveries. Search and account filters apply to the pending list.

**Clear all** confirms a count and removes only the pending entries loaded in the list, including filtered entries. Later arrivals stay in Inbox; refresh loads them after clearing. Approved transactions and durable agent delivery receipts remain intact. An identical agent retry cannot recreate cleared entries.

Agent imports can be paused in Settings without deleting pending entries or credentials. Manual JSON upload and Google Sheets sync have been removed, including `/api/import-settings` and `/api/inbox/sync`. The old Sheets environment variable is no longer used.

Ledger backup and restore remain available separately; pending Inbox entries are excluded from ledger backups.

Inbox flags possible duplicates by date, account and journal movement, including transfers and splits. Similar amounts alone never cause automatic deletion. Open review to inspect matching ledger descriptions, and discard an already-accounted entry or approve a legitimate separate payment. Alerts falling within reconciled dates show an earlier-history warning.

The agent can compare paginated ledger and Inbox records through read-only MCP tools after granting `transactions:read`. Exact source-ID repeats and matching immutable bank references are checked by the server as well. See [the hybrid delivery contract](agent-import.md).

## Live classification

Enter an OpenAI-compatible API base URL, model and API key in **Settings → Agent imports → Live classification**. **Test connection** sends a short test message to the provider. Save and enable the classifier to start processing new SMS, Gmail and webhook alerts. The key is encrypted at rest and the app shows a masked value after saving. Changing endpoints requires a key for the new endpoint.

Live classification queues alerts as they arrive and processes them one at a time. Each queued provider call has up to 90 seconds and includes the alert, active bank, wallet and gift-card accounts, the checkpoint date, pending Inbox entries and up to 100 ledger transactions from the last 14 days. If the comparison data changes while the provider is running, the queue retries with fresh data. Clear new transactions go to Inbox for approval. Confirmed duplicates and non-transactions are ignored.

Unclear alerts, provider failures, exhausted retries and unmatched transactions dated on or before the checkpoint stay pending for manual catch-up or the 22:00 IST backup sweep. Pausing agent imports also pauses live classification. See [ADR-0002](adr-0002-live-inbox-classification.md).

Open **Classification activity** from the Inbox header to see unclassified alerts, alerts sent to Inbox, ignored alerts, and the latest classification result or error. **Classify pending now** processes pending alerts one at a time with up to 90 seconds per provider call.
