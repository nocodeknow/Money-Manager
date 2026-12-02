import type { LedgerDatabase } from "../db/sqlite";
import type { HistoryPage } from "../../shared/history";
import { loadSnapshot } from "../db/repository";
import { deleteTransaction, saveTransaction } from "./ledger";
import { readHistoryRow, type HistoryRow, type UndoContext } from "./history-storage";
import { ApiError } from "./errors";
import { pruneTransactionHistory } from "./history-retention";

export async function listTransactionHistory(binding: LedgerDatabase, cursor?: number): Promise<HistoryPage> {
  if (cursor === undefined) await pruneTransactionHistory(binding);
  const results = await binding.batch([
    binding
      .prepare(
        `WITH boundary AS (SELECT occurred_at FROM transaction_history WHERE id = ?)
      SELECT h.*,
      EXISTS(SELECT 1 FROM transaction_history u WHERE u.undo_of=h.id) AS undone,
      (SELECT MAX(id) FROM transaction_history latest WHERE latest.transaction_id=h.transaction_id) AS latest,
      (SELECT epoch FROM transaction_history_state WHERE id=1) AS current_epoch
      FROM transaction_history h
      WHERE ? IS NULL OR h.occurred_at < (SELECT occurred_at FROM boundary)
        OR (h.occurred_at = (SELECT occurred_at FROM boundary) AND h.id < ?)
      ORDER BY h.occurred_at DESC, h.id DESC LIMIT 31`,
      )
      .bind(cursor ?? null, cursor ?? null, cursor ?? null),
    binding.prepare("SELECT started_at FROM transaction_history_state WHERE id=1"),
  ]);
  const rows = results[0].results as unknown as (HistoryRow & {
    undone: number;
    latest: number;
    current_epoch: number;
  })[];
  const entries = rows.slice(0, 30).map((row) => {
    const undoReason = row.undone
      ? "Already undone."
      : row.epoch !== row.current_epoch
        ? "Before a ledger restore."
        : row.latest !== row.id
          ? "A newer change exists for this transaction."
          : null;
    return { ...readHistoryRow(row), canUndo: undoReason === null, undoReason };
  });
  return {
    entries,
    nextCursor: rows.length > 30 ? entries.at(-1)!.id : null,
    startedAt: results[1].results[0].started_at as string,
  };
}

export async function undoTransactionHistory(binding: LedgerDatabase, id: number) {
  await pruneTransactionHistory(binding);
  const row = await binding
    .prepare("SELECT * FROM transaction_history WHERE id=?")
    .bind(id)
    .first<HistoryRow>();
  if (!row) throw new ApiError(404, "This log entry has expired or could not be found.");
  // A retry after an uncertain response returns the current ledger without replaying the undo.
  const receipt = await binding
    .prepare("SELECT id FROM transaction_history WHERE undo_of=?")
    .bind(id)
    .first();
  if (receipt) return loadSnapshot(binding);
  const entry = readHistoryRow(row);
  const context: UndoContext = { row, before: entry.before, after: entry.after };
  if (!entry.before) await deleteTransaction(binding, row.transaction_id, context);
  else {
    const { id: transactionId, date, type, description, note, accountId, toAccountId, lines } = entry.before;
    await saveTransaction(
      binding,
      { id: transactionId, date, type, description, note, accountId, toAccountId, lines },
      entry.after ? "update" : "create",
      undefined,
      context,
    );
  }
  return loadSnapshot(binding);
}
