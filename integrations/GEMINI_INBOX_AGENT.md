# Gemini transaction Inbox agent — Phase 1

Use these instructions for the cloud Gemini agent that can read the owner's transaction emails. The owner configures its schedule (once or twice daily). Money Manager receives deliveries; it does not run Gemini or read the mailbox.

## One-time setup

1. After this feature is deployed, open **Settings → Import methods → Agent import** in the hosted app.
2. Leave Agent import on (the default). In Gemini's **Connect to an MCP server** form, enter `https://money-manager.meegonemad.qzz.io/api/agent/mcp`.
3. Leave **Client ID** and **Client secret** blank. Money Manager supports OAuth Dynamic Client Registration, so Gemini obtains its own credentials automatically. Do not paste the app's Google sign-in client credentials or an agent token into those fields.
4. Continue the connection flow. Sign in to Money Manager if asked, then approve **Allow Inbox delivery** on the consent page. The grant is limited to submitting pending Inbox entries and maintaining that connection.
5. Verify that **`how_to_instructions`**, **`get_checkpoint`** and **`submit_inbox_entries`** appear. Allow these tools for the scheduled job using Gemini's tool-permission settings. Give Gemini the instructions below. No shell access or general HTTP request tool is needed. OAuth handles access/refresh tokens; do not put those tokens in prompts or ordinary task memory.
6. Configure your runner's schedule and persistent mailbox cursor storage. Start with a small real batch; confirm the receipt and that it appears in Inbox before enabling regular runs. The agent must not approve or discard entries.

JSON upload and Sheets remain available as manual fallbacks, independent of Agent import. Avoid importing the same alerts through multiple methods: manual imports do not share agent deduplication.

## Schedule instruction

> At the beginning of every run, call Money Manager's `how_to_instructions` tool, then follow its current instructions to read Gmail and deliver entries with `submit_inbox_entries`.

The MCP tool returns the maintained brief rules, a submission example and live footnotes listing exact active bank, wallet and gift-card ledger names. Fetch it once per run; no per-agent skill copy is needed. The `revision` identifies the returned content. Rules are maintained centrally in `server/api/agent-instructions.ts`; the reconciliation checkpoint and bank/wallet names are read from the live database on every call. The agent still needs its own Gmail connection, schedule and durable mailbox cursor.

`get_checkpoint` returns `{ "date": "2026-10-31" }`, or `{ "date": null }` if no valid reconciliation checkpoint exists. `how_to_instructions` also includes this date as `checkpointDate` and in its rules. Only parse and push transactions dated **strictly after** the cutoff (1 November onward in this example), even if an older alert arrives later. Invalidated checkpoints are ignored; both tools refresh immediately after a new checkpoint or rollback. Recheck the cutoff before submission. If none exists, ask the owner for a start date. This app checkpoint is separate from the agent's mailbox cursor: only the owner reconciles the books, while the cursor tracks processed emails and confirmed deliveries.

## MCP tool contract

Call `submit_inbox_entries` with these arguments. The MCP client handles the protocol envelope and authentication; Gemini does not construct HTTP requests.

```json
{
  "version": 1,
  "source": "gmail:primary",
  "entries": [
    {
      "id": "18fabc123:transaction-1",
      "date": "2026-11-14",
      "amount": 450.5,
      "account": "HDFC",
      "direction": "debit",
      "narration": "Payment to grocery store"
    }
  ]
}
```

The date is an ISO calendar date (`YYYY-MM-DD`), no earlier than the account opening date and no later than today in India. `amount` is a positive JSON number in rupees with at most two decimal places; it is never a formatted currency string. `direction` is lowercase `debit` or `credit`. Narration is at most 500 characters. Source is at most 120 characters; ID is at most 200. No extra fields are accepted. Each ID must occur only once within a batch. `{"version":1,"source":"gmail:primary","entries":[]}` records a successful empty check.

Tool execution failures have `isError: true`; their text includes JSON with a numeric `status` and an `error` message when the shared importer rejects a batch. SDK argument-validation and unknown-tool errors can be plain text. Never interpret an error result as a delivery receipt. Connection/authentication/rate-limit failures can occur at the transport level before a tool result is returned.

Example successful receipt:

```json
{
  "imported": 1,
  "alreadyReceived": 0,
  "receivedAt": "2026-11-15T06:00:00.000Z",
  "entries": [
    {
      "id": "18fabc123:transaction-1",
      "inboxId": "f547f29f-dfe0-45b7-b394-610b1f7ce491",
      "status": "accepted"
    }
  ]
}
```

A retry returns the same `inboxId` with `status: "already_received"`. Receipts survive approval, discard, Clear all, token rotation and ledger JSON restore. Agent deduplication identifies repeated delivery of the same source ID; it does not identify separate bank alerts about the same underlying payment. Do not merge different alerts solely because their date and amount match.

Use the exact account names returned by `how_to_instructions`; they refresh automatically as ledgers change. The connection cannot read balances or transactions. The current limit is 30 authenticated requests per credential per minute. OAuth connections appear in Settings after their first MCP request and can be revoked there. To reconnect after revocation, remove the old custom app in Gemini and create a fresh connection. Token-header clients remain supported as an optional alternative; their credentials can be generated separately in Settings.
