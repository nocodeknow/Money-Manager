import { z } from "zod";
import type { Account, Category, Person, Transaction } from "../src/types";
import { fromPaise, toPaise } from "./money";
const MAX_JOURNAL_LINES = 100;

export interface LedgerSnapshot {
  accounts: Account[];
  people: Person[];
  categories: Category[];
  transactions: Transaction[];
}

const id = z.string().min(1).max(120);
const name = z
  .string()
  .min(1)
  .max(120)
  .refine((s) => s.trim().length > 0);
const money = z
  .number()
  .finite()
  .refine((n) => {
    try {
      toPaise(n);
      return true;
    } catch {
      return false;
    }
  }, "Amounts must be exact rupees and paise.");
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      value >= "0001-01-01" && !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
    );
  }, "Use a valid calendar date.");

const snapshotSchema = z.object({
  accounts: z.array(
    z.object({
      id,
      name,
      kind: z.enum(["bank", "cash", "wallet", "giftcard", "other"]),
      openingBalance: money,
      openedOn: date,
      detail: z.string().max(1000).optional(),
      archived: z.boolean().optional(),
    }),
  ),
  people: z.array(
    z.object({ id, name, openingBalance: money, openedOn: date, archived: z.boolean().optional() }),
  ),
  categories: z.array(
    z.object({
      id,
      name,
      kind: z.enum(["expense", "income"]),
      parentId: id.nullable(),
      archived: z.boolean().optional(),
    }),
  ),
  transactions: z.array(
    z.object({
      id,
      date,
      type: z.enum(["expense", "income", "transfer", "split"]),
      description: z.string().max(500),
      amount: money,
      grossAmount: money.optional(),
      accountId: id,
      toAccountId: id.optional(),
      categoryId: id.optional(),
      categoryIds: z.array(id).optional(),
      note: z.string().max(4000).optional(),
      source: z.enum(["manual", "import"]),
      lines: z
        .array(
          z.object({ ledgerId: id, debit: money.refine((n) => n >= 0), credit: money.refine((n) => n >= 0) }),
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
export function normalizeParsedSnapshot(snapshot: LedgerSnapshot): LedgerSnapshot {
  // Canonical snapshots omit false/default flags and retain archived records.
  const normalizeArchive = <T extends { archived?: boolean }>({ archived, ...record }: T) => ({
    ...record,
    ...(archived ? { archived: true } : {}),
  });
  snapshot.accounts = snapshot.accounts.map(normalizeArchive);
  snapshot.people = snapshot.people.map(normalizeArchive);
  snapshot.categories = snapshot.categories.map(normalizeArchive);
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
    if (!Number.isSafeInteger(debit) || debit !== credit)
      throw new Error("Journal entries must balance exactly.");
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
    a.date === b.date ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.date < b.date ? 1 : -1,
  );
  return snapshot;
}

export async function snapshotFingerprint(snapshot: LedgerSnapshot): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(snapshot)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
