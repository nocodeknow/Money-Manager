import type { LedgerDatabase, PreparedStatement } from "./sqlite";
import { eq } from "drizzle-orm";
import { createDatabase, prepareQuery } from "./client";
import { toPaise } from "./money";
import { loadSnapshot } from "./repository";
import { bootstrap, journalLines, ledgers, transactions } from "./schema";
import { normalizeSnapshot } from "./snapshot";
import { transactionDateTimestamp } from "./transaction-time";

import { snapshotFingerprint } from "../../shared/snapshot";
export { snapshotFingerprint } from "../../shared/snapshot";

/**
 * Offline, first-install bootstrap. The entire seed commits in one SQLite transaction.
 */
export async function bootstrapLocalDatabase(
  binding: LedgerDatabase,
  input: unknown,
): Promise<"seeded" | "unchanged"> {
  const snapshot = normalizeSnapshot(input);
  const fingerprint = await snapshotFingerprint(snapshot);
  const db = createDatabase(binding);
  const [markers, existingLedgers, existingTransactions] = await db.batch([
    db.select().from(bootstrap),
    db.select({ id: ledgers.id }).from(ledgers).limit(1),
    db.select({ id: transactions.id }).from(transactions).limit(1),
  ]);
  if (markers.length) {
    if (markers[0].fingerprint !== fingerprint)
      throw new Error("This database was seeded from a different snapshot.");
    if ((await snapshotFingerprint(await loadSnapshot(binding))) !== fingerprint) {
      throw new Error("The database has changed since seeding. Existing data will not be overwritten.");
    }
    return "unchanged";
  }
  if (existingLedgers.length || existingTransactions.length) {
    throw new Error("Bootstrap requires an empty ledger database. Existing data will not be overwritten.");
  }
  const statements: PreparedStatement[] = [];
  const add = (query: Parameters<typeof prepareQuery>[1]) => statements.push(prepareQuery(binding, query));
  let sortOrder = 0;
  for (const account of snapshot.accounts) {
    add(
      db.insert(ledgers).values({
        id: account.id,
        name: account.name,
        kind: "asset",
        accountKind: account.kind,
        detail: account.detail,
        archived: account.archived,
        openingBalancePaise: toPaise(account.openingBalance),
        openedOn: account.openedOn,
        sortOrder: sortOrder++,
      }),
    );
  }
  for (const person of snapshot.people) {
    add(
      db.insert(ledgers).values({
        id: person.id,
        name: person.name,
        kind: "person",
        archived: person.archived,
        openingBalancePaise: toPaise(person.openingBalance),
        openedOn: person.openedOn,
        sortOrder: sortOrder++,
      }),
    );
  }
  const orderedCategories = snapshot.categories.map((category) => ({ ...category, sortOrder: sortOrder++ }));
  // Parents are inserted first while the separate sortOrder preserves UI order.
  const inserted = new Set<string>();
  while (inserted.size < orderedCategories.length) {
    for (const category of orderedCategories) {
      if (inserted.has(category.id) || (category.parentId && !inserted.has(category.parentId))) continue;
      add(
        db.insert(ledgers).values({
          id: category.id,
          name: category.name,
          kind: category.kind,
          archived: category.archived,
          parentId: category.parentId,
          sortOrder: category.sortOrder,
        }),
      );
      inserted.add(category.id);
    }
  }
  for (const tx of snapshot.transactions) {
    add(
      db.insert(transactions).values({
        id: tx.id,
        date: tx.date,
        modifiedAt: transactionDateTimestamp(tx.date),
        type: tx.type,
        description: tx.description,
        note: tx.note,
        source: tx.source,
        accountId: tx.accountId,
        toAccountId: tx.toAccountId,
      }),
    );
    // Each row binds five parameters. Keep insert statements bounded.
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
  }
  add(db.insert(bootstrap).values({ id: 1, fingerprint, appliedAt: new Date().toISOString() }));
  await binding.batch(statements);
  // Verify the migration boundary before reporting success.
  if ((await snapshotFingerprint(await loadSnapshot(binding))) !== fingerprint) {
    throw new Error("Seed verification failed: database snapshot differs from the source.");
  }
  return "seeded";
}
