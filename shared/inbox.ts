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
        bankReference: z.string().trim().min(1).max(200).optional(),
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
  bankReference: z.string().max(200).optional(),
  receivedAt: z.string().datetime(),
  reconciledThrough: calendarDate.optional(),
});
export const inboxResponseSchema = z.array(inboxItemSchema);
export type InboxItem = z.infer<typeof inboxItemSchema>;
export type InboxSubmission = z.infer<typeof inboxSubmissionSchema>;

// Bound each delete request; clients can retry the same IDs safely.
export const inboxClearSchema = z.strictObject({ ids: z.array(z.string().uuid()).max(1000) });
