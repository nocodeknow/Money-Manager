# Gemini transaction Inbox agent — Phase 1

Use these instructions for the cloud Gemini agent that can read the owner's transaction emails. The owner configures its schedule (once or twice daily). Money Manager receives deliveries; it does not run Gemini or read the mailbox.

## One-time setup

1. After this feature is deployed, open **Settings → Agent imports** in the hosted app.
2. Leave Agent import on (the default). In Gemini's **Connect to an MCP server** form, enter `https://money-manager.meegonemad.qzz.io/api/agent/mcp`.
3. Leave **Client ID** and **Client secret** blank. Money Manager supports OAuth Dynamic Client Registration, so Gemini obtains its own credentials automatically. Do not paste the app's Google sign-in client credentials or an agent token into those fields.
4. Continue the connection flow. Sign in to Money Manager if asked, then approve **Allow Inbox delivery** on the consent page. New grants allow submitting pending Inbox entries, read-only transaction/Inbox comparison, and maintaining the connection. They never allow posting or editing ledger transactions.
5. Verify that **`how_to_instructions`**, **`get_checkpoint`**, **`list_transactions`**, **`list_inbox`** and **`submit_inbox_entries`** appear. Allow these tools for the scheduled job using Gemini's tool-permission settings. Give Gemini the instructions below. No shell access or general HTTP request tool is needed. OAuth handles access/refresh tokens; do not put those tokens in prompts or ordinary task memory.
6. Configure your runner's schedule and persistent mailbox cursor storage. Start with a small real batch; confirm the receipt and that it appears in Inbox before enabling regular runs. The agent must not approve or discard entries.

Agent delivery is the only import method. Manual JSON uploads and Google Sheets sync are no longer available.

## Schedule instruction

> At the beginning of every run, call Money Manager's `how_to_instructions` tool, then follow its current instructions to read Gmail and deliver entries with `submit_inbox_entries`.

The MCP tool returns the maintained brief rules, a submission example and live footnotes listing exact active bank, wallet and gift-card ledger names. Fetch it once per run; no per-agent skill copy is needed. The `revision` identifies the returned content. Rules are maintained centrally in `server/api/agent-instructions.ts`; the reconciliation checkpoint and bank/wallet names are read from the live database on every call. The agent still needs its own Gmail connection, schedule and durable mailbox cursor.

`get_checkpoint` returns the latest valid reconciled-through date, or null. Normal scans start after that date, but it is not delivery history. For a late older alert, compare earlier ledger/Inbox history and send uncertain missing activity for owner review. Persist the previous checkpoint independently of the mailbox cursor; if it moves backward, rescan the newly uncovered interval even if the cursor passed it. If no checkpoint exists, ask the owner for a start date.

Before submitting, call `list_transactions` and `list_inbox` and follow every `nextCursor`. They default to history after the checkpoint; supply an earlier `after` for earlier comparisons. Require consistent `revision`, `inboxRevision` and `checkpointDate` across all pages and both tools. Restart both reads on 409 or mismatched versions. Include those three fields as `reviewed` in the submission. A denied read is not an empty ledger: reconnect and approve `transactions:read`. Existing submit-only connections are not upgraded silently.

Compare each alert against both lists and the alerts in the current run. Use immutable source IDs or reliable bank references with consistent financial details to confirm a match. Compare both accounts/directions of transfers and individual split allocations. Date and amount alone cannot establish a duplicate: submit uncertain entries for owner review. Never write or edit a ledger transaction.

## MCP tool contract

Call `submit_inbox_entries` with these arguments. The MCP client handles the protocol envelope and authentication; Gemini does not construct HTTP requests.

```json
{
  "version": 1,
  "source": "gmail:primary",
  "reviewed": { "revision": 12, "inboxRevision": 4, "checkpointDate": "2026-10-31" },
  "entries": [
    {
      "id": "18fabc123:transaction-1",
      "date": "2026-11-14",
      "amount": 450.5,
      "account": "HDFC",
      "direction": "debit",
      "narration": "Payment to grocery store",
      "bankReference": "BANK-PROVIDED-UNIQUE-REFERENCE"
    }
  ]
}
```

Use actual versions from your comparison; the example versions are not reusable. Include `bankReference` only when the bank supplies a unique transaction identifier; preserve it exactly and omit it when unavailable. Do not invent references.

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

Use the exact account names returned by `how_to_instructions`; they refresh automatically as ledgers change. With `transactions:read`, the connection can read ledger journal movements and pending Inbox records but cannot edit them or fetch opening balances. The current limit is 30 authenticated requests per credential per minute. OAuth connections appear in Settings after their first MCP request and can be revoked there. To reconnect after revocation, remove the old custom app in Gemini and create a fresh connection. Token-header clients remain supported as an optional alternative; their credentials can be generated separately in Settings.

## Retry and duplicate decisions

Persist exact submitted payloads until their receipts are confirmed. An identical source-ID retry remains safe after its review context goes stale. For a new entry receiving 409 because the comparison changed, reread both lists and retry unresolved entries using the same IDs and financial payload. A different source ID with the same bank reference, account, direction and financial details returns the original Inbox ID. Changed financial details for the same reference conflict. Hold content/reference conflicts for the owner and deliver unrelated valid entries separately. Never change IDs or references to force acceptance.

Retain incomplete scan pages and unresolved deliveries; do not advance past unacknowledged messages. Reconnect old OAuth custom apps with the new comparison permission before using the hybrid schedule. Restoring an older ledger may remove previously delivered transactions while retaining their receipts; report that mismatch to the owner instead of inventing new IDs to reimport them.
