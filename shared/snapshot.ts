import { z } from "zod/v4";
import type { Account, Category, Person, Transaction } from "../src/types";
import { calendarDate, rupees, storedName } from "./contracts";
import { fromPaise, MAX_PAISE, toPaise } from "./money";

/** Match SQLite BINARY text order, including supplementary Unicode in imported IDs. */
export function compareIds(a: string, b: string) {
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
const MAX_JOURNAL_LINES = 100;

export interface LedgerSnapshot {
  accounts: Account[];
  people: Person[];
  categories: Category[];
  transactions: Transaction[];
}

const id = z.string().min(1).max(120);

const snapshotSchema = z.strictObject({
  accounts: z.array(
    z.strictObject({
      id,
      name: storedName,
      kind: z.enum(["bank", "cash", "wallet", "giftcard", "other"]),
      openingBalance: rupees,
      openedOn: calendarDate,
      detail: z.string().max(1000).optional(),
      archived: z.boolean().optional(),
    }),
  ),
  people: z.array(
    z.strictObject({
      id,
      name: storedName,
      openingBalance: rupees,
      openedOn: calendarDate,
      archived: z.boolean().optional(),
    }),
  ),
  categories: z.array(
    z.strictObject({
      id,
      name: storedName,
      kind: z.enum(["expense", "income"]),
      parentId: id.nullable(),
      archived: z.boolean().optional(),
    }),
  ),
  transactions: z.array(
    z.strictObject({
      id,
      date: calendarDate,
      type: z.enum(["expense", "income", "transfer", "split"]),
      description: z.string().max(500),
      amount: rupees,
      grossAmount: rupees.optional(),
      accountId: id,
      toAccountId: id.optional(),
      categoryId: id.optional(),
      categoryIds: z.array(id).optional(),
      note: z.string().max(4000).optional(),
      source: z.enum(["manual", "import"]),
      lines: z
        .array(
          z.strictObject({
            ledgerId: id,
            debit: rupees.nonnegative(),
            credit: rupees.nonnegative(),
          }),
        )
        .min(2)
        .max(MAX_JOURNAL_LINES),
    }),
  ),
});

/** Same split normalization as the existing frontend seed, with strict migration validation. */
export function normalizeSnapshot(input: unknown): LedgerSnapshot {
  return normalizeParsedSnapshot(snapshotSchema.parse(input));
}

/** Validate journal relationships after structural parsing, without parsing large files twice. */
export function normalizeParsedSnapshot(input: LedgerSnapshot): LedgerSnapshot {
  // Canonical snapshots omit false/default flags and retain archived records without mutating input.
  const normalizeArchive = <T extends { archived?: boolean }>({ archived, ...record }: T) => ({
    ...record,
    ...(archived ? { archived: true } : {}),
  });
  const snapshot: LedgerSnapshot = {
    accounts: input.accounts.map(normalizeArchive),
    people: input.people.map(normalizeArchive),
    categories: input.categories.map(normalizeArchive),
    transactions: input.transactions,
  };
  const kinds = new Map<string, "asset" | "person" | "expense" | "income">();
  for (const [items, kind, prefix] of [
    [snapshot.accounts, "asset", "acc_"],
    [snapshot.people, "person", "per_"],
    [snapshot.categories.filter((c) => c.kind === "expense"), "expense", "exp_"],
    [snapshot.categories.filter((c) => c.kind === "income"), "income", "inc_"],
  ] as const) {
    for (const item of items) {
      if (!item.id.startsWith(prefix) || item.id.length <= 4 || kinds.has(item.id)) {
        throw new Error("Ledger IDs must be unique and match their kind.");
      }
      kinds.set(item.id, kind);
    }
  }
  const categories = new Map(snapshot.categories.map((c) => [c.id, c]));
  const validated = new Set<string>();
  for (const category of snapshot.categories) {
    const seen = new Set<string>();
    let current: Category | undefined = category;
    while (current && !validated.has(current.id)) {
      if (seen.has(current.id)) throw new Error("Category hierarchy cannot contain a cycle.");
      seen.add(current.id);
      const parent: Category | undefined = current.parentId ? categories.get(current.parentId) : undefined;
      if (current.parentId && (!parent || parent.kind !== current.kind))
        throw new Error("Categories require existing parents of the same kind and cannot form a cycle.");
      current = parent;
    }
    for (const id of seen) validated.add(id);
  }
  const parentCategories = new Set(snapshot.categories.map((category) => category.parentId).filter(Boolean));
  const txIds = new Set<string>();
  snapshot.transactions = snapshot.transactions.map((tx) => {
    if (txIds.has(tx.id)) throw new Error("Transaction IDs must be unique.");
    txIds.add(tx.id);
    const seenDebit = new Set<string>();
    const seenCredit = new Set<string>();
    let debit = 0;
    let credit = 0;
    const categoryIds: string[] = [];
    for (const line of tx.lines) {
      const kind = kinds.get(line.ledgerId);
      const d = toPaise(line.debit);
      const c = toPaise(line.credit);
      const sideSeen = d > 0 ? seenDebit : seenCredit;
      if (!kind || sideSeen.has(line.ledgerId) || d > 0 === c > 0) {
        throw new Error(
          "Journal allocations must reference unique ledgers per side and have exactly one positive side.",
        );
      }
      if ((kind === "expense" && c > 0) || (kind === "income" && d > 0)) {
        throw new Error("Category allocations must follow the ledger's income/expense direction.");
      }
      if (parentCategories.has(line.ledgerId))
        throw new Error("Only leaf categories accept transaction entries.");
      if (kind === "expense" || kind === "income") categoryIds.push(line.ledgerId);
      debit += d;
      credit += c;
      sideSeen.add(line.ledgerId);
    }
    if (!Number.isSafeInteger(debit) || debit !== credit || credit > MAX_PAISE)
      throw new Error("Journal entries must balance exactly within the supported amount range.");
    const hasLedger = (id: string) => seenDebit.has(id) || seenCredit.has(id);
    if (!hasLedger(tx.accountId) || (tx.toAccountId && !hasLedger(tx.toAccountId))) {
      throw new Error("Transaction display accounts must be part of the journal entry.");
    }
    const split = tx.lines.length > 2;
    if (split && toPaise(tx.grossAmount ?? tx.amount) !== credit) {
      throw new Error("Split entry value does not match its journal lines.");
    }
    if (!split) {
      const debitLine = tx.lines.find((l) => l.debit > 0)!;
      const creditLine = tx.lines.find((l) => l.credit > 0)!;
      const cashLike = (ledgerId: string) => ["asset", "person"].includes(kinds.get(ledgerId)!);
      const valid =
        (tx.type === "expense" &&
          kinds.get(debitLine.ledgerId) === "expense" &&
          cashLike(creditLine.ledgerId) &&
          tx.accountId === creditLine.ledgerId &&
          !tx.toAccountId) ||
        (tx.type === "income" &&
          kinds.get(creditLine.ledgerId) === "income" &&
          cashLike(debitLine.ledgerId) &&
          tx.accountId === debitLine.ledgerId &&
          !tx.toAccountId) ||
        (tx.type === "transfer" &&
          tx.accountId !== tx.toAccountId &&
          cashLike(debitLine.ledgerId) &&
          cashLike(creditLine.ledgerId) &&
          tx.accountId === creditLine.ledgerId &&
          tx.toAccountId === debitLine.ledgerId);
      if (!valid || toPaise(tx.amount) !== credit)
        throw new Error("Simple transaction does not match its journal entry.");
    }
    if (
      (tx.categoryId && tx.categoryId !== categoryIds[0]) ||
      (tx.categoryIds && JSON.stringify(tx.categoryIds) !== JSON.stringify(categoryIds))
    ) {
      throw new Error("Transaction categories do not match the journal entry.");
    }
    // Omit undefined values so normalized snapshots compare exactly after JSON round trips.
    const normalized: Transaction = {
      id: tx.id,
      date: tx.date,
      type: split ? "split" : tx.type,
      description: tx.description,
      amount: fromPaise(credit),
      accountId: tx.accountId,
      ...(tx.toAccountId ? { toAccountId: tx.toAccountId } : {}),
      ...(categoryIds[0] ? { categoryId: categoryIds[0] } : {}),
      ...(categoryIds.length ? { categoryIds } : {}),
      ...(tx.note !== undefined ? { note: tx.note } : {}),
      source: tx.source,
      lines: tx.lines,
    };
    return normalized;
  });
  snapshot.transactions.sort((a, b) =>
    a.date === b.date ? compareIds(b.id, a.id) : a.date < b.date ? 1 : -1,
  );
  return snapshot;
}

export async function snapshotFingerprint(snapshot: LedgerSnapshot): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(snapshot)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
