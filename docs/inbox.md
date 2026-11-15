# Review Inbox

Agents are the only source of imported entries. In **Settings → Agent imports**, connect an agent through the MCP server URL or create an optional token credential. See [agent setup and delivery](agent-import.md).

Agent delivery creates pending Inbox entries without changing balances. Review each entry using the transaction form, then approve it as an expense, income, transfer or split, or discard it. Refresh Inbox to load recent deliveries. Search and account filters apply to the pending list.

**Clear all** removes every pending entry, including filtered entries, after confirmation. Approved transactions and durable agent delivery receipts remain intact. An identical agent retry cannot recreate cleared entries.

Agent imports can be paused in Settings without deleting pending entries or credentials. Manual JSON upload and Google Sheets sync have been removed, including `/api/import-settings` and `/api/inbox/sync`. The old Sheets environment variable is no longer used.

Ledger backup and restore remain available separately; pending Inbox entries are excluded from ledger backups.
