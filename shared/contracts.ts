import { z } from "zod/v4";
import { toPaise } from "./money";

export const ledgerId = z
  .string()
  .min(5)
  .max(120)
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    "Ledger ID must contain only alphanumeric characters, underscores, and hyphens.",
  );
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      value >= "0001-01-01" && !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
    );
  }, "Use a valid calendar date.");
export const rupees = z
  .number()
  .finite()
  .refine((value) => {
    try {
      toPaise(value);
      return true;
    } catch {
      return false;
    }
  }, "Amounts must be exact rupees and paise within the supported range.");
const name = z.string().trim().min(1).max(120);
// Reads must preserve migration/backup text. Only new form writes are trimmed.
export const storedName = z
  .string()
  .min(1)
  .max(120)
  .refine((value) => value.trim().length > 0);
export const transactionWriteSchema = z
  .strictObject({
    id: z.string().startsWith("tx_").min(4).max(120),
    date: calendarDate,
    type: z.enum(["expense", "income", "transfer", "split"]),
    description: z.string().trim().max(500),
    note: z.string().trim().max(4000).optional(),
    accountId: ledgerId,
    toAccountId: ledgerId.optional(),
    lines: z
      .array(z.strictObject({ ledgerId, debit: rupees.nonnegative(), credit: rupees.nonnegative() }))
      .min(2)
      .max(100),
  })
  .refine(
    (tx) => (tx.type === "split" ? tx.lines.length >= 3 : tx.lines.length === 2),
    "Transaction type must match its journal allocations.",
  );
export const accountWriteSchema = z.strictObject({
  id: z.string().startsWith("acc_").min(5).max(120),
  name,
  kind: z.enum(["bank", "cash", "wallet", "giftcard", "other"]),
  openingBalance: rupees,
  openedOn: calendarDate,
  detail: z.string().trim().max(1000).optional(),
});
export const personWriteSchema = z.strictObject({
  id: z.string().startsWith("per_").min(5).max(120),
  name,
  openingBalance: rupees,
  openedOn: calendarDate,
});
export type TransactionWrite = z.infer<typeof transactionWriteSchema>;
export type AccountWrite = z.infer<typeof accountWriteSchema>;
export type PersonWrite = z.infer<typeof personWriteSchema>;

export const transactionResponseSchema = transactionWriteSchema.safeExtend({
  description: z.string().max(500),
  note: z.string().max(4000).optional(),
  amount: rupees,
  source: z.enum(["manual", "import"]),
  categoryId: ledgerId.optional(),
  categoryIds: z.array(ledgerId).optional(),
});
export const categoryWriteSchema = z
  .strictObject({
    id: ledgerId,
    name,
    kind: z.enum(["expense", "income"]),
    parentId: ledgerId.nullable(),
  })
  .refine(
    (category) => category.id.startsWith(category.kind === "expense" ? "exp_" : "inc_"),
    "Category ID must match its kind.",
  );
export const archiveWriteSchema = z.strictObject({ archived: z.boolean() });
export const accountResponseSchema = accountWriteSchema.extend({
  name: storedName,
  detail: z.string().max(1000).optional(),
  archived: z.boolean().optional(),
});
export const personResponseSchema = personWriteSchema.extend({
  name: storedName,
  archived: z.boolean().optional(),
});
export const categoryResponseSchema = categoryWriteSchema.safeExtend({
  name: storedName,
  archived: z.boolean().optional(),
});
export const ledgerCatalogSchema = z.strictObject({
  accounts: z.array(accountResponseSchema),
  people: z.array(personResponseSchema),
  categories: z.array(categoryResponseSchema),
});
export const snapshotResponseSchema = ledgerCatalogSchema.extend({
  transactions: z.array(transactionResponseSchema),
});
export type CategoryWrite = z.infer<typeof categoryWriteSchema>;
export type LedgerCatalog = z.infer<typeof ledgerCatalogSchema>;
