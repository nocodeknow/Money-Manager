import { z } from "zod/v4";
import { transactionResponseSchema } from "./contracts";
import type { Transaction } from "../src/types";

// Changing these limits also requires updating the retention trigger in a new migration.
export const HISTORY_RETENTION_DAYS = 30;
export const HISTORY_MAX_ENTRIES = 1000;

export const historyEntrySchema = z.object({
  id: z.number().int().positive(),
  transactionId: z.string().min(1).max(120),
  action: z.enum(["create", "update", "delete", "undo"]),
  occurredAt: z.string().datetime(),
  before: transactionResponseSchema.nullable(),
  after: transactionResponseSchema.nullable(),
  ledgerNames: z.record(z.string(), z.string()),
  undoOf: z.number().int().positive().nullable(),
  canUndo: z.boolean(),
  undoReason: z.string().nullable(),
});
export const historyPageSchema = z.object({
  entries: z.array(historyEntrySchema),
  nextCursor: z.number().int().positive().nullable(),
  startedAt: z.string().datetime(),
});
export type HistoryEntry = z.infer<typeof historyEntrySchema>;
export type HistoryPage = z.infer<typeof historyPageSchema>;

/** Compare persisted values, independent of derived category fields and object key order. */
export function transactionVersion(tx: Transaction | null | undefined): string {
  return JSON.stringify(
    tx
      ? [
          tx.id,
          tx.date,
          tx.type,
          tx.description,
          tx.note ?? null,
          tx.source,
          tx.accountId,
          tx.toAccountId ?? null,
          tx.lines.map((line) => [line.ledgerId, line.debit, line.credit]),
        ]
      : null,
  );
}
