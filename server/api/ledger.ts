import { listCheckpoints, protectCheckpoint } from "./checkpoints";
import type { LedgerDatabase, PreparedStatement } from "../db/sqlite";
import { eq, sql } from "drizzle-orm";
import type { AccountWrite, PersonWrite, TransactionWrite } from "../../shared/contracts";
import { categoryIsArchived } from "../../shared/categories";
import { createDatabase, prepareQuery } from "../db/client";
import { fromPaise, toPaise } from "../db/money";
import { loadCatalog, loadTransactionContext } from "../db/repository";
import {
  assertUndoState,
  commitHistoryMutation,
  historyInsert,
  runGuardedBatch,
  type UndoContext,
} from "./history-storage";
import { transactionVersion, transactionVersionTag } from "../../shared/history";
import { inboxEntries, journalLines, ledgers, transactions } from "../db/schema";
import { normalizeSnapshot } from "../db/snapshot";
import { ApiError } from "./errors";

export async function saveTransaction(
  binding: LedgerDatabase,
  input: TransactionWrite,
  mode: "create" | "update",
  inboxId?: string,
  undo?: UndoContext,
  baseVersion?: string,
) {
  if (
    inboxId &&
    input.date > new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())
  )
    throw new ApiError(400, "Transaction date cannot be in the future.");
  const { snapshot, state, checkpointPage } = await loadTransactionContext(binding, input.id);
  const original = snapshot.transactions[0];
  if (undo) await assertUndoState(binding, undo, original);
  const historical = undo?.before ?? original;
  if (mode === "update" && !original)
    throw new ApiError(404, "Transaction no longer exists. Reload your ledger.");
  const allLedgers = [...snapshot.accounts, ...snapshot.people, ...snapshot.categories];
  const previousIds = new Set(historical?.lines.map((line) => line.ledgerId));
  for (const line of input.lines) {
    const ledger = allLedgers.find((record) => record.id === line.ledgerId);
    if (!ledger) throw new ApiError(400, "An allocation references a ledger that does not exist.");
    const category = snapshot.categories.find((record) => record.id === ledger.id);
    if ("openedOn" in ledger && input.date < ledger.openedOn)
      throw new ApiError(400, "Transaction date cannot be before a ledger's opening date.");
    const archived = category ? categoryIsArchived(category.id, snapshot.categories) : ledger.archived;
    if (archived && (!historical || !previousIds.has(ledger.id)))
      throw new ApiError(400, "Archived ledgers cannot be used in new allocations.");
    if (
      category &&
      snapshot.categories.some((child) => child.parentId === category.id) &&
      (!historical || !previousIds.has(ledger.id))
    )
      throw new ApiError(400, "Choose a category without subcategories for new allocations.");
  }
  let tx;
  try {
    tx = normalizeSnapshot({
      ...snapshot,
      transactions: [
        {
          ...input,
          amount: fromPaise(input.lines.reduce((total, line) => total + toPaise(line.credit), 0)),
          source: undo?.before?.source ?? original?.source ?? (inboxId ? "import" : "manual"),
        },
      ],
    }).transactions[0];
  } catch (error) {
    throw new ApiError(400, error instanceof Error ? error.message : "Invalid transaction.");
  }
  // A repeated create with the same stable client ID is safe after an uncertain network response.
  if (mode === "create" && original) {
    if (JSON.stringify(tx) === JSON.stringify(original)) return { transaction: original, created: false };
    throw new ApiError(409, "A different transaction already uses this ID.");
  }
  if (mode === "update" && !undo && transactionVersion(tx) === transactionVersion(original))
    return { transaction: original!, created: false };
  // The editor started from an older copy: someone else changed it since. Never overwrite silently.
  if (mode === "update" && !undo && baseVersion && baseVersion !== transactionVersionTag(original))
    throw new ApiError(
      409,
      "This transaction was changed elsewhere after you opened it. Reload to see the latest version, then edit again.",
    );
  const db = createDatabase(binding);
  if (
    inboxId &&
    !(await db.select({ id: inboxEntries.id }).from(inboxEntries).where(eq(inboxEntries.id, inboxId)).get())
  )
    throw new ApiError(404, "This Inbox entry was already approved or discarded. Refresh the Inbox.");
  const statements: PreparedStatement[] = [];
  const add = (query: Parameters<typeof prepareQuery>[1]) => statements.push(prepareQuery(binding, query));
  const header = {
    date: tx.date,
    type: tx.type,
    description: tx.description,
    note: tx.note ?? null,
    source: tx.source,
    accountId: tx.accountId,
    toAccountId: tx.toAccountId ?? null,
    modifiedAt: new Date().toISOString(),
  };
  if (mode === "update") {
    add(db.update(transactions).set({ posted: false }).where(eq(transactions.id, tx.id)));
    add(db.delete(journalLines).where(eq(journalLines.transactionId, tx.id)));
    add(db.update(transactions).set(header).where(eq(transactions.id, tx.id)));
  } else if (inboxId) {
    // Consume first. The conditional insert and line foreign keys ensure a concurrent
    // discard/approval cannot post an entry that no longer exists. Any failure rolls back consumption.
    statements.push(binding.prepare("DELETE FROM inbox_entries WHERE id = ?").bind(inboxId));
    statements.push(
      binding
        .prepare(
          `INSERT INTO transactions
      (id, date, type, description, note, source, account_id, to_account_id, modified_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`,
        )
        .bind(
          tx.id,
          header.date,
          header.type,
          header.description,
          header.note,
          header.source,
          header.accountId,
          header.toAccountId,
          header.modifiedAt,
        ),
    );
  } else add(db.insert(transactions).values({ id: tx.id, ...header }));
  for (let offset = 0; offset < tx.lines.length; offset += 20) {
    add(
      db.insert(journalLines).values(
        tx.lines.slice(offset, offset + 20).map((line, index) => ({
          transactionId: tx.id,
          position: offset + index,
          ledgerId: line.ledgerId,
          debitPaise: toPaise(line.debit),
          creditPaise: toPaise(line.credit),
        })),
      ),
    );
  }
  add(db.update(transactions).set({ posted: true }).where(eq(transactions.id, tx.id)));
  statements.push(historyInsert(binding, mode, original ?? null, tx, snapshot, undo, header.modifiedAt));
  try {
    await commitHistoryMutation(
      binding,
      state.revision,
      statements,
      original && original.date < tx.date ? original.date : tx.date,
      undo,
      checkpointPage,
    );
  } catch (error) {
    if (
      inboxId &&
      !(await db.select({ id: inboxEntries.id }).from(inboxEntries).where(eq(inboxEntries.id, inboxId)).get())
    ) {
      throw new ApiError(409, "This inbox entry was already processed or discarded.");
    }
    throw error;
  }
  return { transaction: tx, created: mode === "create" };
}

export async function deleteTransaction(binding: LedgerDatabase, id: string, undo?: UndoContext) {
  const { snapshot, state, checkpointPage } = await loadTransactionContext(binding, id);
  const original = snapshot.transactions[0];
  if (undo) await assertUndoState(binding, undo, original);
  // DELETE retries are idempotent and do not create duplicate history.
  if (!original) return;
  await commitHistoryMutation(
    binding,
    state.revision,
    [
      binding.prepare("DELETE FROM transactions WHERE id = ?").bind(id),
      historyInsert(binding, "delete", original, null, snapshot, undo),
    ],
    original.date,
    undo,
    checkpointPage,
  );
}

export async function addLedger(
  binding: LedgerDatabase,
  input: AccountWrite | PersonWrite,
  kind: "asset" | "person",
) {
  const db = createDatabase(binding);
  const existing = await db.select().from(ledgers).where(eq(ledgers.id, input.id)).get();
  if (existing) {
    const catalog = await loadCatalog(binding);
    const record = (kind === "asset" ? catalog.accounts : catalog.people).find(
      (ledger) => ledger.id === input.id,
    );
    if (record && JSON.stringify(record) === JSON.stringify(input)) return record;
    throw new ApiError(409, "A different ledger already uses this ID.");
  }
  const duplicate = await db
    .select({ id: ledgers.id })
    .from(ledgers)
    .where(sql`${ledgers.kind} IN ('asset','person') AND lower(${ledgers.name}) = lower(${input.name})`)
    .limit(1);
  if (duplicate.length) throw new ApiError(409, "An account or person already has this name.");
  const page = await listCheckpoints(binding);
  const protection = await protectCheckpoint(
    binding,
    input.openingBalance !== 0 ? input.openedOn : undefined,
    page,
  );
  await runGuardedBatch(binding, page.revision, () =>
    protection.batch([
      prepareQuery(
        binding,
        db.insert(ledgers).values({
          id: input.id,
          name: input.name,
          kind,
          accountKind: "kind" in input ? input.kind : null,
          detail: "detail" in input ? input.detail : null,
          openingBalancePaise: toPaise(input.openingBalance),
          openedOn: input.openedOn,
          sortOrder: sql`(SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ledgers)`,
        }),
      ),
    ]),
  );
  return input;
}
