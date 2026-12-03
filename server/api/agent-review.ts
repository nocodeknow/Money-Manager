import { z } from "zod/v4";
import {
  agentReviewQuerySchema,
  type AgentReviewQuery,
  agentTransactionPageSchema,
  agentInboxPageSchema,
} from "../../shared/agent-review";
import { calendarDate } from "../../shared/contracts";
import type { LedgerDatabase } from "../db/sqlite";
import { ApiError } from "./errors";

const cursorSchema = z.strictObject({
  kind: z.enum(["transactions", "inbox"]),
  checkpointDate: calendarDate.nullable(),
  after: calendarDate.nullable(),
  revision: z.number().int().nonnegative(),
  inboxRevision: z.number().int().nonnegative(),
  date: calendarDate,
  id: z.string().max(120),
});

export const agentReviewStateSql = `SELECT revision, (SELECT revision FROM inbox_read_state WHERE id=1) AS inboxRevision,
    (SELECT MAX(date) FROM reconciliation_checkpoints WHERE invalidated_at IS NULL) AS checkpointDate
    FROM ledger_state WHERE id=1`;
export const agentTransactionColumns = `t.id,t.date,t.type,t.description,NULL AS note,t.source,
       (SELECT json_object('source',r.source,'id',r.source_id,'bankReference',r.bank_reference)
        FROM agent_inbox_receipts r WHERE t.id LIKE 'tx_%' AND r.inbox_id = substr(t.id, 4)
        ORDER BY (r.event_key IS NOT NULL) DESC,r.received_at,r.source,r.source_id LIMIT 1) AS delivery,
       (SELECT json_group_array(json_object('ledgerId',j.ledger_id,'ledgerName',l.name,
       'debit',j.debit_paise/100.0,'credit',j.credit_paise/100.0) ORDER BY j.position)
       FROM journal_lines j JOIN ledgers l ON l.id=j.ledger_id WHERE j.transaction_id=t.id) AS lines`;
export const agentInboxColumns = `t.id,t.date,t.amount_paise/100.0 AS amount,t.account_id AS accountId,
       (SELECT name FROM ledgers WHERE id=t.account_id) AS account,t.direction,
       t.narration_hint AS narrationHint,t.received_at AS receivedAt,t.bank_reference AS bankReference`;

/** Bounded, consistent read pages; no balances, credentials or transaction mutations. */
export async function readAgentReviewPage(
  db: LedgerDatabase,
  kind: "transactions" | "inbox",
  input: AgentReviewQuery,
) {
  const query = agentReviewQuerySchema.parse(input);
  let cursor: z.infer<typeof cursorSchema> | undefined;
  if (query.cursor) {
    try {
      cursor = cursorSchema.parse(JSON.parse(query.cursor));
    } catch {
      throw new ApiError(400, "Invalid comparison cursor. Restart this read.");
    }
    if (cursor.kind !== kind) throw new ApiError(400, "This cursor belongs to a different comparison tool.");
  }
  // The page and its state come from one database batch. A second read detects changes while
  // constructing SQL from the cutoff; clients restart rather than silently skip a changed page.
  const state = await db
    .prepare(agentReviewStateSql)
    .first<{ revision: number; inboxRevision: number; checkpointDate: string | null }>();
  if (!state) throw new Error("Ledger state is missing.");
  const after = cursor ? cursor.after : (query.after ?? state.checkpointDate);
  if (
    cursor &&
    (cursor.revision !== state.revision ||
      cursor.inboxRevision !== state.inboxRevision ||
      cursor.checkpointDate !== state.checkpointDate ||
      (query.after !== undefined && query.after !== cursor.after))
  )
    throw new ApiError(409, "Your comparison changed. Restart both reads before deciding what to submit.");
  const table = kind === "transactions" ? "transactions" : "inbox_entries";
  const filter = kind === "transactions" ? "t.posted=1" : "1=1";
  const columns = kind === "transactions" ? agentTransactionColumns : agentInboxColumns;
  const results = await db.batch([
    db.prepare(agentReviewStateSql),
    db
      .prepare(
        `SELECT ${columns} FROM ${table} t WHERE ${filter}
      AND (? IS NULL OR t.date>?) AND (? IS NULL OR t.date>? OR (t.date=? AND t.id>?))
      ORDER BY t.date,t.id LIMIT ?`,
      )
      .bind(
        after,
        after,
        cursor?.date ?? null,
        cursor?.date ?? null,
        cursor?.date ?? null,
        cursor?.id ?? null,
        query.limit + 1,
      ),
  ]);
  const current = results[0].results[0] as unknown as typeof state;
  if (
    current.revision !== state.revision ||
    current.inboxRevision !== state.inboxRevision ||
    current.checkpointDate !== state.checkpointDate
  )
    throw new ApiError(409, "Your comparison changed. Restart both reads before deciding what to submit.");
  const rows = results[1].results;
  const selected = rows.slice(0, query.limit);
  const last = selected.at(-1);
  const metadata = {
    ...state,
    after,
    nextCursor:
      rows.length > query.limit && last
        ? JSON.stringify({ kind, ...state, after, date: last.date, id: last.id })
        : null,
  };
  return kind === "transactions"
    ? agentTransactionPageSchema.parse({
        ...metadata,
        transactions: selected.map((row) => ({
          ...row,
          lines: JSON.parse(String(row.lines)),
          delivery: row.delivery ? JSON.parse(String(row.delivery)) : null,
        })),
      })
    : agentInboxPageSchema.parse({
        ...metadata,
        entries: selected.map(({ bankReference, ...row }) => ({
          ...row,
          ...(bankReference ? { bankReference } : {}),
        })),
      });
}
