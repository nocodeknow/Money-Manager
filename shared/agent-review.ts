import { z } from "zod/v4";
import { calendarDate, ledgerId, rupees } from "./contracts";
import { inboxItemSchema } from "./inbox";

// Cursors carry both the ledger revision and the effective cutoff. Changing either requires a rescan.
export const agentReviewQuerySchema = z.strictObject({
  after: calendarDate.optional(),
  cursor: z.string().max(1000).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export const agentTransactionSchema = z.strictObject({
  id: z.string(),
  date: calendarDate,
  type: z.enum(["expense", "income", "transfer", "split"]),
  description: z.string(),
  note: z.string().nullable(),
  delivery: z
    .strictObject({ source: z.string(), id: z.string(), bankReference: z.string().nullable() })
    .nullable(),
  source: z.enum(["manual", "import"]),
  lines: z.array(
    z.strictObject({
      ledgerId,
      ledgerName: z.string(),
      debit: rupees.nonnegative(),
      credit: rupees.nonnegative(),
    }),
  ),
});
const page = {
  checkpointDate: calendarDate.nullable(),
  after: calendarDate.nullable(),
  revision: z.number().int().nonnegative(),
  inboxRevision: z.number().int().nonnegative(),
  nextCursor: z.string().nullable(),
};
export const agentTransactionPageSchema = z.strictObject({
  ...page,
  transactions: z.array(agentTransactionSchema),
});
export const agentInboxPageSchema = z.strictObject({
  ...page,
  entries: z.array(inboxItemSchema.extend({ account: z.string() })),
});
export type AgentReviewQuery = z.input<typeof agentReviewQuerySchema>;
