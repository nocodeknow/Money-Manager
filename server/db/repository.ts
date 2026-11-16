import type { LedgerDatabase, QueryResult } from "./sqlite";
import { asc } from "drizzle-orm";
import type { Account, Category, Person, Transaction } from "../../src/types";
import { createDatabase } from "./client";
import { fromPaise } from "./money";
import { ledgers, ledgerState } from "./schema";
import type { LedgerCatalog } from "../../shared/contracts";
import type { LedgerRow, TransactionRow, JournalLineRow } from "./schema";
import type { LedgerSnapshot } from "./snapshot";
import type { CheckpointPage } from "../../shared/checkpoints";

// Pack bounded groups in SQLite to avoid thousands of per-cell ORM conversions
// during snapshot reads. Identifiers and expressions below are fixed code literals.
function packedQuery(
  binding: LedgerDatabase,
  columns: Record<string, string>,
  from: string,
  order: string,
  transactionId?: string,
) {
  const selection = Object.entries(columns)
    .map(([name, expression]) => `${expression} AS ${name}`)
    .join(",");
  const object = Object.keys(columns)
    .map((name) => `'${name}',${name}`)
    .join(",");
  const statement = binding.prepare(`
    SELECT json_group_array(json_object(${object}) ORDER BY snapshot_position) AS data
    FROM (SELECT ${selection}, row_number() OVER (ORDER BY ${order}) AS snapshot_position ${from})
    GROUP BY CAST((snapshot_position - 1) / 32 AS INTEGER)
    ORDER BY CAST((snapshot_position - 1) / 32 AS INTEGER)`);
  return transactionId === undefined ? statement : statement.bind(transactionId);
}
function snapshotQueries(binding: LedgerDatabase, transactionId?: string) {
  const filter = transactionId === undefined ? "" : " AND t.id = ?";
  return [
    packedQuery(
      binding,
      {
        id: "id",
        kind: "kind",
        name: "name",
        accountKind: "account_kind",
        detail: "detail",
        parentId: "parent_id",
        openingBalancePaise: "opening_balance_paise",
        openedOn: "opened_on",
        archived: "archived",
        sortOrder: "sort_order",
      },
      "FROM ledgers",
      "sort_order",
    ),
    packedRowQuery(
      binding,
      {
        id: "t.id",
        date: "t.date",
        type: "t.type",
        description: "t.description",
        note: "t.note",
        source: "t.source",
        accountId: "t.account_id",
        toAccountId: "t.to_account_id",
        posted: "t.posted",
      },
      `FROM transactions t WHERE t.posted = 1${filter}`,
      "t.rowid",
      transactionId,
    ),
    packedRowQuery(
      binding,
      {
        transactionId: "j.transaction_id",
        position: "j.position",
        ledgerId: "j.ledger_id",
        debitPaise: "j.debit_paise",
        creditPaise: "j.credit_paise",
      },
      `FROM journal_lines j JOIN transactions t ON t.id=j.transaction_id WHERE t.posted=1${filter}`,
      "j.rowid",
      transactionId,
    ),
  ];
}
function packedRowQuery(
  binding: LedgerDatabase,
  columns: Record<string, string>,
  from: string,
  rowid: string,
  transactionId?: string,
) {
  // Rowids only partition bounded transport batches, never business identity/order.
  // Sort decoded headers and each transaction's <=100 lines in JS instead of
  // computing SQL window positions and multiple global sorts to pack rows.
  const object = Object.entries(columns)
    .map(([name, expression]) => `'${name}',${expression}`)
    .join(",");
  const statement = binding.prepare(`SELECT json_group_array(json_object(${object})) AS data
    ${from} GROUP BY CAST((${rowid} - 1) / 32 AS INTEGER)`);
  return transactionId === undefined ? statement : statement.bind(transactionId);
}

/** Match SQLite BINARY text order, including supplementary Unicode in imported IDs. */
function compareIds(a: string, b: string) {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const left = a.codePointAt(i)!;
    const right = b.codePointAt(j)!;
    if (left !== right) return left < right ? -1 : 1;
    i += left > 0xffff ? 2 : 1;
    j += right > 0xffff ? 2 : 1;
  }
  return i < a.length ? 1 : j < b.length ? -1 : 0;
}
function unpack<T>(result: QueryResult<{ data: string }>): T[] {
  return result.results.flatMap((row) => JSON.parse(row.data) as T[]);
}
function unpackSnapshot(results: QueryResult<{ data: string }>[]) {
  return snapshotFromRows(
    unpack<LedgerRow>(results[0]),
    unpack<TransactionRow>(results[1]).sort((a, b) =>
      a.date === b.date ? compareIds(b.id, a.id) : a.date < b.date ? 1 : -1,
    ),
    unpack<JournalLineRow>(results[2]),
  );
}

/** A consistent database snapshot; batches prevent reads spanning concurrent edits. */
export async function loadSnapshot(binding: LedgerDatabase, transactionId?: string): Promise<LedgerSnapshot> {
  return unpackSnapshot(await binding.batch<{ data: string }>(snapshotQueries(binding, transactionId)));
}

function restoreStateQuery(binding: LedgerDatabase) {
  return binding.prepare(`SELECT json_object('id',id,'revision',revision,'lastRestoreId',last_restore_id,
      'lastRestoreHash',last_restore_hash,'lastRestoreRevision',last_restore_revision) AS data
      FROM ledger_state WHERE id = 1`);
}
function snapshotWithState(results: QueryResult<{ data: string }>[]) {
  if (!results[3].results[0]) throw new Error("Missing ledger revision. Apply database migrations.");
  const state = JSON.parse(results[3].results[0].data) as typeof ledgerState.$inferSelect;
  return { snapshot: unpackSnapshot(results), state };
}
export async function loadSnapshotWithState(binding: LedgerDatabase, transactionId?: string) {
  return snapshotWithState(
    await binding.batch<{ data: string }>([
      ...snapshotQueries(binding, transactionId),
      restoreStateQuery(binding),
    ]),
  );
}

/** One consistent preflight read, including only checkpoints that can protect a write. */
export async function loadTransactionContext(binding: LedgerDatabase, transactionId: string) {
  const results = await binding.batch([
    ...snapshotQueries(binding, transactionId),
    restoreStateQuery(binding),
    binding.prepare(`SELECT id,date,created_at AS createdAt,invalidated_at AS invalidatedAt,
      invalidated_from AS invalidatedFrom FROM reconciliation_checkpoints
      WHERE invalidated_at IS NULL ORDER BY date DESC,created_at DESC,id DESC`),
  ]);
  const context = snapshotWithState(results as QueryResult<{ data: string }>[]);
  const checkpointPage: CheckpointPage = {
    checkpoints: results[4].results as unknown as CheckpointPage["checkpoints"],
    revision: context.state.revision,
  };
  return { ...context, checkpointPage };
}

type RestoreState = typeof ledgerState.$inferSelect;
export async function loadRestoreState(binding: LedgerDatabase): Promise<RestoreState> {
  const state = await binding
    .prepare(
      `SELECT id, revision, last_restore_id AS lastRestoreId,
    last_restore_hash AS lastRestoreHash, last_restore_revision AS lastRestoreRevision
    FROM ledger_state WHERE id = 1`,
    )
    .first<RestoreState>();
  if (!state) throw new Error("Missing ledger revision. Apply database migrations.");
  return state;
}

/** Counts and revision in one consistent statement; review needs no financial text. */
export async function loadLedgerSummary(binding: LedgerDatabase) {
  const summary = await binding
    .prepare(
      `SELECT revision,
    (SELECT count(*) FROM ledgers WHERE kind = 'asset') AS accounts,
    (SELECT count(*) FROM ledgers WHERE kind = 'person') AS people,
    (SELECT count(*) FROM ledgers WHERE kind IN ('expense','income')) AS categories,
    (SELECT count(*) FROM transactions WHERE posted = 1) AS transactions,
    (SELECT count(*) FROM journal_lines j JOIN transactions t ON t.id = j.transaction_id WHERE t.posted = 1) AS allocations,
    (SELECT count(*) FROM ledgers WHERE archived = 1) AS archived
    FROM ledger_state WHERE id = 1`,
    )
    .first<{
      revision: number;
      accounts: number;
      people: number;
      categories: number;
      transactions: number;
      allocations: number;
      archived: number;
    }>();
  if (!summary) throw new Error("Missing ledger revision. Apply database migrations.");
  const { revision, ...current } = summary;
  return { revision, current };
}

function snapshotFromRows(
  ledgerRows: LedgerRow[],
  txRows: TransactionRow[],
  lineRows: JournalLineRow[],
): LedgerSnapshot {
  const { accounts, people, categories } = catalogFromRows(ledgerRows);
  const kinds = new Map(ledgerRows.map((row) => [row.id, row.kind]));
  const linesByTx = new Map<string, typeof lineRows>();
  for (const line of lineRows) {
    const lines = linesByTx.get(line.transactionId) ?? [];
    lines.push(line);
    linesByTx.set(line.transactionId, lines);
  }
  const result: Transaction[] = txRows.map((row) => {
    const lines = (linesByTx.get(row.id) ?? []).sort((a, b) => a.position - b.position);
    const categoryIds = lines
      .filter((line) => ["expense", "income"].includes(kinds.get(line.ledgerId)!))
      .map((line) => line.ledgerId);
    return {
      id: row.id,
      date: row.date,
      type: row.type,
      description: row.description,
      amount: fromPaise(lines.reduce((sum, line) => sum + line.creditPaise, 0)),
      accountId: row.accountId,
      ...(row.toAccountId !== null ? { toAccountId: row.toAccountId } : {}),
      ...(categoryIds[0] ? { categoryId: categoryIds[0], categoryIds } : {}),
      ...(row.note !== null ? { note: row.note } : {}),
      source: row.source,
      lines: lines.map((line) => ({
        ledgerId: line.ledgerId,
        debit: fromPaise(line.debitPaise),
        credit: fromPaise(line.creditPaise),
      })),
    };
  });
  return { accounts, people, categories, transactions: result };
}

export function catalogFromRows(ledgerRows: LedgerRow[]): LedgerCatalog {
  const accounts: Account[] = [];
  const people: Person[] = [];
  const categories: Category[] = [];
  for (const row of ledgerRows) {
    if (row.kind === "asset") {
      if (!row.accountKind || !row.openedOn) throw new Error("Invalid stored account.");
      accounts.push({
        id: row.id,
        name: row.name,
        kind: row.accountKind,
        openingBalance: fromPaise(row.openingBalancePaise),
        openedOn: row.openedOn,
        ...(row.detail !== null ? { detail: row.detail } : {}),
        ...(row.archived ? { archived: true } : {}),
      });
    } else if (row.kind === "person") {
      if (!row.openedOn) throw new Error("Invalid stored person.");
      people.push({
        id: row.id,
        name: row.name,
        openingBalance: fromPaise(row.openingBalancePaise),
        openedOn: row.openedOn,
        ...(row.archived ? { archived: true } : {}),
      });
    } else {
      categories.push({
        id: row.id,
        name: row.name,
        kind: row.kind,
        parentId: row.parentId,
        ...(row.archived ? { archived: true } : {}),
      });
    }
  }
  return { accounts, people, categories };
}
export async function loadCatalog(binding: LedgerDatabase): Promise<LedgerCatalog> {
  return catalogFromRows(
    await createDatabase(binding).select().from(ledgers).orderBy(asc(ledgers.sortOrder)),
  );
}
