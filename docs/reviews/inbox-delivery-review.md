# Inbox delivery and replay review

Reviewed 2026-11-16. Scope: agent collection instructions, HTTP/MCP ingestion, durable receipts, reconciliation checkpoints, approval/discard/clear, and backup recovery. Agent runner/mailbox storage is external to this repository, so its actual cursor behavior was not verified.

## Answer to the checkpoint scenario

The checkpoint is a reconciled-through date, not a record of delivered messages. If it stays at 1 October, the agent can rescan a transaction from 5 October on every run. That rescan does not recreate an Inbox row when it submits the same `source`, entry `id`, and extracted payload: the server returns `already_received` using `agent_inbox_receipts`. Approval, discard, Clear all, credential rotation, and checkpoint rollback retain these receipts. Uncertain network delivery can therefore be retried safely with the original payload.

This guarantee is deterministic for that identity; it is not a probability. It does not guarantee that an LLM will choose the same source, ID, or extracted fields on its next run. The current integration depends on that consistency.

## Implementation follow-up

The hybrid implementation adds scoped read-only MCP comparisons with consistent versioned pages, checked submission context, optional durable bank-reference deduplication across message/source aliases, and owner-visible possible-match and reconciled-date warnings. The updated instructions cover late alerts, cursor rollback and exact-payload retries. The observations below describe the original audit baseline. Restore recovery and operating the external mailbox cursor remain explicit limitations; the app does not claim automatic semantic deduplication when source identity and reliable references are absent.

## Confirmed risks at the audit baseline

### 1. High: delivery identity is chosen by the agent and can change

`server/api/agent-import.ts` looks up receipts by `(source, source_id)`. Both fields are arbitrary strings supplied by the caller. A different source such as `gmail:personal` versus `gmail:primary`, or a different entry ID, makes the same financial event a new delivery. The content fingerprint is only compared after an identity match; it is not a cross-identity duplicate detector. This affects pending and already-approved events. A generic mailbox alias may also be reused across runners/mailboxes without an app-managed identity.

Reproduction: deliver the same payload under the original source/ID, a changed source, and a changed ID. All three create Inbox rows. Existing ledger entries without matching receipts also do not prevent first delivery of the same event.

Recommendation: establish a persistent mailbox identity and immutable provider message ID plus a stable per-event identifier. Do not use run timestamps or extraction ordering as identity. Keep exact submission payloads until receipts are confirmed. Flag likely duplicate financial events for review without automatically merging legitimate same-date/same-amount payments. Instruction-only discipline reduces risk but cannot enforce identity.

### 2. High: the server does not enforce the reconciliation cutoff

The maintained instructions and MCP descriptions say to submit only transactions strictly after the latest valid checkpoint. `prepareInboxRows` validates account activity, opening date, and today's date; neither it nor `importAgentInbox` checks the checkpoint. A fresh transaction on or before a checkpoint is accepted. A stale agent can also submit after the checkpoint advances between its read and write.

Reproduction: insert a valid checkpoint on the entry's transaction date, then submit a fresh entry dated that day. It is accepted. Reading a checkpoint before submission does not provide a write-time guarantee. No-checkpoint ingestion is likewise not gated on the start-date approval requested in the instructions.

Recommendation: enforce the cutoff for fresh entries in the ingestion transaction, including races with checkpoint creation. Preserve receipts for exact retries even when the current checkpoint now covers their dates. Define an explicit policy for an absent checkpoint instead of depending solely on a prompt.

### 3. High: recovery can leave receipts and ledger contents out of sync

Same-database ledger JSON restore deletes transactions absent from the chosen backup and clears pending Inbox entries, while retaining all delivery receipts. Replaying an event removed by restore returns `already_received`, with nothing in Inbox and potentially no corresponding ledger transaction. Receipts do not distinguish pending, approved, discarded, or removed-by-restore states.

Reproduction: create an older ledger backup, approve a delivered entry, restore the older backup, then retry the identical delivery. The approved transaction is absent, the retry is suppressed, and Inbox stays empty. The same issue applies to pending entries cleared by restore. This is consistent with the current restore implementation, but there is no recovery workflow to requeue selected missing events.

The opposite risk exists on a fresh database restored from ledger JSON: JSON backups omit agent receipts, so imported transactions in the ledger have no delivery history to suppress a rescan. A full database backup includes receipts, but restoring an older full database also rewinds its receipt history; the runner's independently stored cursor may then be ahead of it.

Recommendation: make delivery disposition and its ledger link explicit, and provide an owner-controlled requeue/reconciliation path following restore. Retain normal replay protection; do not solve recovery by deleting every receipt or changing source IDs. Coordinate receipt/ledger recovery with the external mailbox cursor.

### 4. High, integration risk: checkpoint rollback does not imply mailbox-cursor rewind

The instructions correctly distinguish the financial checkpoint from a durable mailbox cursor. They require an overlapping lookback but specify no durable record of skipped messages or response to a cutoff moving backward. The application cannot inspect or reset that external cursor.

Example: checkpoint is 31 October; an alert for 20 October is excluded, and the mailbox cursor advances beyond it. A later edit invalidates the checkpoint back to 15 October. If the runner follows only its forward cursor and short overlap, it may never revisit the excluded 20 October alert. The event has no receipt because it was never delivered, so receipt-based deduplication cannot help recover it.

This is a collection-contract gap, not a reproduced failure of a connected runner. Similarly, date-based cursors, pagination, late-arriving alerts, and stopping a multi-page scan after partial success can miss messages if runner persistence is incomplete.

Recommendation: persist the last observed checkpoint, detect backward changes, and explicitly rescan the newly uncovered interval. Track skipped and unresolved messages, use immutable message IDs, and advance collection progress only after all required pages and delivery receipts are accounted for. Bound overlaps deliberately rather than leaving them unspecified.

### 5. Medium: benign extraction changes can block unrelated new deliveries

The fingerprint includes exact account name and narration as well as date, amount, and direction. Renaming an account or rephrasing narration on re-extraction makes a known ID conflict with its original receipt. One conflicting row rejects the entire batch, including unrelated new rows.

Reproduction: accept an HDFC entry, rename the account, and resend that ID using the current account name alongside a fresh entry. The batch fails with 409 and the fresh entry is not staged. Retrying the original, unchanged payload still returns `already_received`, even after the old account name ceases to be active. The conflict check is protective; renaming IDs to bypass it would introduce duplicates.

Recommendation: persist exact outbound payloads for retries, map accounts to stable identities, and provide a way to quarantine/report conflicting entries while independently delivering unrelated valid batches. Do not silently overwrite receipts or treat a conflict as success.

### 6. Medium: separate alerts for one financial event remain separate deliveries

A debit alert and a credit alert for an internal transfer have different message identities. Both are accepted, and approving each as the same transfer posts it twice. Email plus SMS or repeated bank notification messages create the same class of risk. The maintained instructions currently tell agents to keep alerts separate and not classify them; they do not instruct the runner to pick one side.

Instructions can reduce this when a reliable shared reference establishes that alerts describe one event. Date and amount alone are insufficient. Silently dropping one side risks missing real transactions. A reliable application workflow would let the owner link another notification to an existing transfer or resolve a duplicate warning.

## Approved change applied

Clear all now snapshots the loaded Inbox IDs when confirmation opens and shows their count. It clears only those IDs, including filtered entries. Later arrivals stay; approval of a selected entry in another session remains safe because deletes are idempotent and affect only still-pending rows. Requests without an explicit ID selection fail closed. Large selections are sent in bounded batches of 1,000 IDs and can be retried without widening the selection. Delivery receipts remain intact. Split-mode behavior is unchanged, as requested.

## Verification

Six temporary SQLite audit scenarios passed: replay after checkpoint invalidation; changed identity; cutoff bypass; first delivery matching an existing ledger event; account-rename conflict; and restore suppressing a removed event. These were characterization checks of current behavior, not fixes for those risks.

The Clear all change adds frontend coverage for the confirmed ID set/count and later refresh, transport coverage for 1,001 IDs, SQLite coverage for arrivals/retries/invalid selections, and Cloudflare D1 coverage for scoped deletion and receipt retention. The complete `npm run check` passed under Node 24: type checks, lint, formatting, 226 frontend tests, 128 SQLite/server tests, 42 Cloudflare tests, and production build. A desktop Chromium test confirmed the dialog count, exact deletion IDs, preservation of a delivery arriving during confirmation, automatic refresh, and no browser errors. No connected agent schedule was executed.
