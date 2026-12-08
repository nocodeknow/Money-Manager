import { HISTORY_MAX_ENTRIES, HISTORY_RETENTION_DAYS } from "../../shared/history";
import type { LedgerDatabase } from "../db/sqlite";

export function historyRetentionStatements(binding: LedgerDatabase) {
  return [
    // Remove aged entries first so the cap applies to the remaining recent entries.
    binding.prepare(`DELETE FROM transaction_history
      WHERE occurred_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${HISTORY_RETENTION_DAYS} days')`),
    binding.prepare(`DELETE FROM transaction_history
      WHERE id < COALESCE((SELECT id FROM transaction_history ORDER BY id DESC LIMIT 1 OFFSET ${HISTORY_MAX_ENTRIES - 1}), 0)`),
  ];
}

/** No transaction/ledger rows are touched; freed SQLite pages are reused by future changes. */
export async function pruneTransactionHistory(binding: LedgerDatabase) {
  await binding.batch(historyRetentionStatements(binding));
}
