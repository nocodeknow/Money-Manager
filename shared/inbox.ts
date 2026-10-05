import { z } from "zod/v4";
import { calendarDate, ledgerId, rupees } from "./contracts";

// Every sender uses this contract. Display dates are converted by the sender to ISO.
export const inboxSubmissionSchema = z.strictObject({
  version: z.literal(1),
  entries: z
    .array(
      z.strictObject({
        date: calendarDate,
        amount: rupees.positive(),
        account: z.string().min(1).max(120),
        direction: z.enum(["debit", "credit"]),
        narration: z.string().max(500),
      }),
    )
    .min(1)
    .max(100),
});
export const inboxItemSchema = z.strictObject({
  id: z.string().uuid(),
  date: calendarDate,
  amount: rupees.positive(),
  accountId: ledgerId,
  direction: z.enum(["debit", "credit"]),
  narrationHint: z.string().max(500),
  receivedAt: z.string().datetime(),
});
export const inboxResponseSchema = z.array(inboxItemSchema);
export type InboxItem = z.infer<typeof inboxItemSchema>;
export type InboxSubmission = z.infer<typeof inboxSubmissionSchema>;

export const inboxSyncResponseSchema = z.strictObject({
  imported: z.number().int().nonnegative(),
  alreadyImported: z.boolean(),
});
export type InboxSyncResult = z.infer<typeof inboxSyncResponseSchema>;
