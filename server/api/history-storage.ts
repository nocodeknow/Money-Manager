import { protectCheckpoint } from "./checkpoints";
import type { LedgerDatabase } from "../db/sqlite";
import type { Transaction } from "../../src/types";
import type { LedgerSnapshot } from "../../shared/snapshot";
import type { HistoryEntry } from "../../shared/history";
import { transactionVersion } from "../../shared/history";
import { ApiError } from "./errors";
import { loadSnapshot } from "../db/repository";
import { historyRetentionStatements } from "./history-retention";
import type { CheckpointPage } from "../../shared/checkpoints";

export interface HistoryRow {
  id: number;
  transaction_id: string;
  action: HistoryEntry["action"];
  occurred_at: string;
  before_json: string | null;
  after_json: string | null;
  ledger_names_json: string;
  undo_of: number | null;
  epoch: number;
}
export function readHistoryRow(row: HistoryRow) {
  return {
    id: row.id,
    transactionId: row.transaction_id,
    action: row.action,
    occurredAt: row.occurred_at,
    before: row.before_json ? (JSON.parse(row.before_json) as Transaction) : null,
    after: row.after_json ? (JSON.parse(row.after_json) as Transaction) : null,
    ledgerNames: JSON.parse(row.ledger_names_json) as Record<string, string>,
    undoOf: row.undo_of,
  };
}

export interface UndoContext {
  row: HistoryRow;
  before: Transaction | null;
  after: Transaction | null;
}
export const undoConflict = "This transaction has changed since this log entry. Refresh the edit log.";

export async function assertUndoState(binding: LedgerDatabase, undo: UndoContext, current?: Transaction) {
  const status = await binding
    .prepare(
      `SELECT
    (SELECT epoch FROM transaction_history_state WHERE id=1) AS epoch,
    (SELECT MAX(id) FROM transaction_history WHERE transaction_id=?) AS latest,
    (SELECT id FROM transaction_history WHERE undo_of=?) AS undone`,
    )
    .bind(undo.row.transaction_id, undo.row.id)
    .first<{ epoch: number; latest: number; undone: number | null }>();
  if (!status || status.epoch !== undo.row.epoch)
    throw new ApiError(409, "This entry predates a ledger restore and can no longer be undone.");
  if (
    status.undone ||
    status.latest !== undo.row.id ||
    transactionVersion(current) !== transactionVersion(undo.after)
  )
    throw new ApiError(409, undoConflict);
}

export function revisionGuard(binding: LedgerDatabase, revision: number, undo?: UndoContext) {
  // A failing CHECK aborts the whole batch, including the financial mutation and its log.
  return binding
    .prepare(
      `UPDATE ledger_state SET revision = CASE WHEN revision = ?
    ${
      undo
        ? `AND (SELECT epoch FROM transaction_history_state WHERE id=1) = ?
      AND (SELECT MAX(id) FROM transaction_history WHERE transaction_id=?) = ?
      AND NOT EXISTS (SELECT 1 FROM transaction_history WHERE undo_of=?)`
        : ""
    }
    THEN revision ELSE -1 END WHERE id=1`,
    )
    .bind(revision, ...(undo ? [undo.row.epoch, undo.row.transaction_id, undo.row.id, undo.row.id] : []));
}

export function historyInsert(
  binding: LedgerDatabase,
  action: "create" | "update" | "delete",
  before: Transaction | null,
  after: Transaction | null,
  snapshot: LedgerSnapshot,
  undo?: UndoContext,
  occurredAt = new Date().toISOString(),
) {
  const referenced = new Set(
    [...(before?.lines ?? []), ...(after?.lines ?? [])].map((line) => line.ledgerId),
  );
  const names = Object.fromEntries(
    [...snapshot.accounts, ...snapshot.people, ...snapshot.categories]
      .filter((record) => referenced.has(record.id))
      .map((record) => [record.id, record.name]),
  );
  return binding
    .prepare(
      `INSERT INTO transaction_history
    (transaction_id,action,occurred_at,before_json,after_json,ledger_names_json,undo_of,epoch)
    VALUES (?,?,?,?,?,?,?,(SELECT epoch FROM transaction_history_state WHERE id=1))`,
    )
    .bind(
      (after ?? before)!.id,
      undo ? "undo" : action,
      occurredAt,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      JSON.stringify(names),
      undo?.row.id ?? null,
    );
}

export async function runGuardedBatch<T>(
  binding: LedgerDatabase,
  expectedRevision: number,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/constraint|CHECK|UNIQUE/i.test(message)) {
      const current = await binding
        .prepare("SELECT revision FROM ledger_state WHERE id=1")
        .first<number>("revision");
      if (current !== expectedRevision)
        throw new ApiError(409, "Ledger changed concurrently. Reload and try again.");
    }
    throw error;
  }
}

export async function commitHistoryMutation(
  binding: LedgerDatabase,
  revision: number,
  statements: Parameters<LedgerDatabase["batch"]>[0],
  affectedDate: string,
  undo?: UndoContext,
  checkpointPage?: CheckpointPage,
) {
  const protection = await protectCheckpoint(binding, affectedDate, checkpointPage);
  try {
    await protection.batch(
      [revisionGuard(binding, revision, undo), ...statements],
      historyRetentionStatements(binding),
    );
  } catch (error) {
    const current = await binding
      .prepare("SELECT revision FROM ledger_state WHERE id=1")
      .first<number>("revision");
    if (current !== revision)
      throw new ApiError(
        409,
        undo ? undoConflict : "Your ledger changed while saving. Reload and try again.",
      );
    // Unique undo receipts also protect retries and simultaneous requests.
    if (undo)
      await assertUndoState(
        binding,
        undo,
        (await loadSnapshot(binding, undo.row.transaction_id)).transactions[0],
      );
    throw error;
  }
}
