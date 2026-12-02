import { listCheckpoints, protectCheckpoint } from "./checkpoints";
import type { LedgerDatabase } from "../db/sqlite";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AccountWrite, CategoryWrite, PersonWrite } from "../../shared/contracts";
import type { Category } from "../../src/types";
import { categoryIsArchived, categoryIsWithin } from "../../shared/categories";
import { createDatabase } from "../db/client";
import { toPaise } from "../db/money";
import { catalogFromRows, loadCatalog, loadRestoreState } from "../db/repository";
import { journalLines, ledgers, ledgerState, transactions, type LedgerRow } from "../db/schema";
import { runGuardedBatch } from "./history-storage";
import { ApiError } from "./errors";

function revisionGuardQuery(db: ReturnType<typeof createDatabase>, revision: number) {
  return db
    .update(ledgerState)
    .set({
      revision: sql`CASE WHEN ${ledgerState.revision} = ${revision} THEN ${ledgerState.revision} ELSE -1 END`,
    })
    .where(eq(ledgerState.id, 1));
}

function branchBottomUp(rootId: string, categories: Category[]): string[] {
  const result: string[] = [];
  const visit = (id: string) => {
    for (const child of categories) {
      if (child.parentId === id) visit(child.id);
    }
    result.push(id);
  };
  visit(rootId);
  return result;
}

export async function updateBalanceLedger(
  binding: LedgerDatabase,
  input: AccountWrite | PersonWrite,
  kind: "asset" | "person",
) {
  const catalog = await loadCatalog(binding);
  const existing = (kind === "asset" ? catalog.accounts : catalog.people).find(
    (record) => record.id === input.id,
  );
  if (!existing) throw new ApiError(404, "This ledger no longer exists. Reload your ledger.");
  if (
    [...catalog.accounts, ...catalog.people].some(
      (record) => record.id !== input.id && record.name.toLowerCase() === input.name.toLowerCase(),
    )
  )
    throw new ApiError(409, "An account or person already has this name.");
  const db = createDatabase(binding);
  const [earliest] = await db
    .select({ date: sql<string | null>`min(${transactions.date})` })
    .from(journalLines)
    .innerJoin(transactions, eq(journalLines.transactionId, transactions.id))
    .where(and(eq(journalLines.ledgerId, input.id), eq(transactions.posted, true)));
  if (earliest.date && input.openedOn > earliest.date)
    throw new ApiError(
      400,
      `Opening date cannot be after the first transaction (${earliest.date.split("-").reverse().join("-")}).`,
    );
  const financialChange =
    existing.openingBalance !== input.openingBalance || existing.openedOn !== input.openedOn;
  const page = await listCheckpoints(binding);
  const protection = await protectCheckpoint(
    binding,
    financialChange ? [existing.openedOn, input.openedOn].sort()[0] : undefined,
    page,
  );
  const guardedDb = createDatabase(protection);
  const [updated, rows] = await runGuardedBatch(binding, page.revision, () =>
    guardedDb.batch([
      db
        .update(ledgers)
        .set({
          name: input.name,
          openingBalancePaise: toPaise(input.openingBalance),
          openedOn: input.openedOn,
          ...("kind" in input ? { accountKind: input.kind, detail: input.detail ?? null } : {}),
        })
        .where(and(eq(ledgers.id, input.id), eq(ledgers.kind, kind)))
        .returning({ id: ledgers.id }),
      db.select().from(ledgers).orderBy(asc(ledgers.sortOrder)),
    ]),
  );
  if (!updated.length) throw new ApiError(404, "This ledger no longer exists.");
  return catalogFromRows(rows);
}

export async function saveCategory(binding: LedgerDatabase, input: CategoryWrite, mode: "create" | "update") {
  const { revision } = await loadRestoreState(binding);
  const catalog = await loadCatalog(binding);
  const existing = catalog.categories.find((record) => record.id === input.id);
  if (mode === "update" && !existing)
    throw new ApiError(404, "This category no longer exists. Reload your ledger.");
  if (existing && existing.kind !== input.kind)
    throw new ApiError(400, "An existing category cannot change between income and expense.");
  if (mode === "create" && existing) {
    if (existing.name === input.name && existing.kind === input.kind && existing.parentId === input.parentId)
      return catalog;
    throw new ApiError(409, "A different category already uses this ID.");
  }
  if (input.parentId) {
    const parent = catalog.categories.find((record) => record.id === input.parentId);
    if (!parent || parent.kind !== input.kind)
      throw new ApiError(400, "Choose a parent category of the same kind.");
    if (
      input.parentId !== existing?.parentId &&
      (await binding
        .prepare("SELECT 1 FROM journal_lines WHERE ledger_id = ? LIMIT 1")
        .bind(input.parentId)
        .first())
    )
      throw new ApiError(
        400,
        "A category with transaction entries cannot become a parent. Choose an unused category or create a new group.",
      );
    if (categoryIsWithin(input.parentId, input.id, catalog.categories))
      throw new ApiError(400, "A category cannot be placed inside itself or its descendants.");
    if (
      categoryIsArchived(parent.id, catalog.categories) &&
      !(existing?.archived && existing.parentId === parent.id)
    )
      throw new ApiError(400, "Restore the parent category before adding or moving categories into it.");
  }
  if (
    catalog.categories.some(
      (record) =>
        record.id !== input.id &&
        record.kind === input.kind &&
        record.parentId === input.parentId &&
        record.name.toLowerCase() === input.name.toLowerCase(),
    )
  )
    throw new ApiError(409, "A category with this name already exists under this parent.");
  const db = createDatabase(binding);
  const query =
    mode === "create"
      ? db
          .insert(ledgers)
          .values({ ...input, sortOrder: sql`(SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ledgers)` })
          .returning({ id: ledgers.id })
      : db
          .update(ledgers)
          .set({ name: input.name, parentId: input.parentId })
          .where(eq(ledgers.id, input.id))
          .returning({ id: ledgers.id });
  const [, updated, rows] = await runGuardedBatch(binding, revision, () =>
    db.batch([
      revisionGuardQuery(db, revision),
      query,
      db.select().from(ledgers).orderBy(asc(ledgers.sortOrder)),
    ]),
  );
  if (!updated.length) throw new ApiError(404, "This category no longer exists.");
  return catalogFromRows(rows);
}

export async function setLedgerArchived(binding: LedgerDatabase, id: string, archived: boolean) {
  const { revision } = await loadRestoreState(binding);
  const catalog = await loadCatalog(binding);
  const existing = [...catalog.accounts, ...catalog.people, ...catalog.categories].find(
    (record) => record.id === id,
  );
  if (!existing) throw new ApiError(404, "This ledger no longer exists. Reload your ledger.");
  const category = catalog.categories.find((record) => record.id === id);
  if (!archived && category?.parentId && categoryIsArchived(category.parentId, catalog.categories))
    throw new ApiError(400, "Restore the parent category first.");
  const db = createDatabase(binding);
  if (archived && category) {
    const updateQueries = branchBottomUp(id, catalog.categories).map((nodeId) =>
      db.update(ledgers).set({ archived: true }).where(eq(ledgers.id, nodeId)).returning({ id: ledgers.id }),
    );
    const results = await runGuardedBatch(binding, revision, () =>
      db.batch([
        revisionGuardQuery(db, revision),
        ...updateQueries,
        db.select().from(ledgers).orderBy(asc(ledgers.sortOrder)),
      ]),
    );
    const updated = results[results.length - 2] as { id: string }[];
    const rows = results[results.length - 1] as LedgerRow[];
    if (!updated.length) throw new ApiError(404, "This ledger no longer exists. Reload your ledger.");
    return catalogFromRows(rows);
  }
  const condition =
    archived && !category
      ? and(
          eq(ledgers.id, id),
          // Check in the write itself, using integer paise and every posted entry.
          sql`${ledgers.openingBalancePaise} + COALESCE((
            SELECT SUM(line.debit_paise - line.credit_paise)
            FROM journal_lines line JOIN transactions entry ON entry.id = line.transaction_id
            WHERE line.ledger_id = ${ledgers.id} AND entry.posted = 1
          ), 0) = 0`,
        )
      : !archived && category
        ? and(
            eq(ledgers.id, id),
            sql`NOT EXISTS (SELECT 1 FROM ledgers p WHERE p.id = ${ledgers.parentId} AND p.archived = 1)`,
          )
        : eq(ledgers.id, id);
  const [, updated, rows] = await runGuardedBatch(binding, revision, () =>
    db.batch([
      revisionGuardQuery(db, revision),
      db.update(ledgers).set({ archived }).where(condition).returning({ id: ledgers.id }),
      db.select().from(ledgers).orderBy(asc(ledgers.sortOrder)),
    ]),
  );
  if (!updated.length)
    throw new ApiError(
      400,
      category
        ? "Restore the parent category first."
        : catalog.accounts.some((account) => account.id === id)
          ? "An account must have a zero balance before it can be archived."
          : "A person must have a zero balance before they can be archived.",
    );
  return catalogFromRows(rows);
}

export async function deleteLedger(binding: LedgerDatabase, id: string) {
  const catalog = await loadCatalog(binding);
  if (![...catalog.accounts, ...catalog.people, ...catalog.categories].some((record) => record.id === id))
    throw new ApiError(404, "This ledger no longer exists. Reload your ledger.");
  const db = createDatabase(binding);
  // Guard the deletion itself, including unposted entries, pending inbox alerts, and display references.
  const blocked = await binding
    .prepare(
      `SELECT 1 WHERE
    EXISTS(SELECT 1 FROM journal_lines WHERE ledger_id=?) OR
    EXISTS(SELECT 1 FROM transactions WHERE account_id=? OR to_account_id=?) OR
    EXISTS(SELECT 1 FROM inbox_entries WHERE account_id=?) OR
    EXISTS(SELECT 1 FROM ledgers WHERE parent_id=?)`,
    )
    .bind(id, id, id, id, id)
    .first();
  if (blocked)
    throw new ApiError(
      409,
      "Only ledgers with no entries, pending Inbox alerts, or child categories can be deleted.",
    );
  const balanceLedger = [...catalog.accounts, ...catalog.people].find((record) => record.id === id);
  const page = await listCheckpoints(binding);
  const protection = await protectCheckpoint(
    binding,
    balanceLedger?.openingBalance ? balanceLedger.openedOn : undefined,
    page,
  );
  const guardedDb = createDatabase(protection);
  const [deleted, rows] = await runGuardedBatch(binding, page.revision, () =>
    guardedDb.batch([
      db
        .delete(ledgers)
        .where(
          and(
            eq(ledgers.id, id),
            sql`NOT EXISTS (SELECT 1 FROM journal_lines WHERE ledger_id = ${id})`,
            sql`NOT EXISTS (SELECT 1 FROM transactions WHERE account_id = ${id} OR to_account_id = ${id})`,
            sql`NOT EXISTS (SELECT 1 FROM inbox_entries WHERE account_id = ${id})`,
            sql`NOT EXISTS (SELECT 1 FROM ledgers WHERE parent_id = ${id})`,
          ),
        )
        .returning({ id: ledgers.id }),
      db.select().from(ledgers).orderBy(asc(ledgers.sortOrder)),
    ]),
  );
  if (!deleted.length)
    throw new ApiError(
      409,
      "Only ledgers with no entries, pending Inbox alerts, or child categories can be deleted.",
    );
  return catalogFromRows(rows);
}
