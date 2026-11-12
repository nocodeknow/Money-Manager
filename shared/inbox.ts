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

// Source IDs are agent metadata; the app imports every row without deduplication.
export const localInboxSchema = z.strictObject({
  version: z.literal(1),
  entries: z
    .array(
      inboxSubmissionSchema.shape.entries.element.extend({
        id: z.string().trim().min(1).max(200),
      }),
    )
    .max(100),
});
export type LocalInbox = z.infer<typeof localInboxSchema>;
export const importMethodSchema = z.enum(["local-json", "google-sheets"]);
export const importPreferencesSchema = z.strictObject({
  enabledMethods: z.array(importMethodSchema).max(1),
});
export const importSettingsSchema = importPreferencesSchema.extend({
  localPath: z.string(),
  localJsonUpload: z.boolean().optional(),
  sheetsConfigured: z.boolean(),
});
export type ImportSettings = z.infer<typeof importSettingsSchema>;
export type ImportPreferences = z.infer<typeof importPreferencesSchema>;
