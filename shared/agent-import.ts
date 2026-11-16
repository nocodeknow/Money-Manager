import { z } from "zod/v4";
import { calendarDate } from "./contracts";
import { inboxSubmissionSchema } from "./inbox";
const agentEntriesSchema = z.strictObject({
  version: z.literal(1),
  entries: z
    .array(
      inboxSubmissionSchema.shape.entries.element.extend({
        id: z.string().trim().min(1).max(200),
      }),
    )
    .max(100),
});

export const agentSubmissionSchema = agentEntriesSchema
  .extend({
    source: z.string().trim().min(1).max(120),
    reviewed: z
      .strictObject({
        revision: z.number().int().nonnegative(),
        inboxRevision: z.number().int().nonnegative(),
        checkpointDate: calendarDate.nullable(),
      })
      .optional(),
  })
  .refine((value) => new Set(value.entries.map((entry) => entry.id)).size === value.entries.length, {
    message: "Each entry must have a unique source ID within the batch.",
  });
export const agentCredentialWriteSchema = z.strictObject({ name: z.string().trim().min(1).max(80) });
export const agentSettingsWriteSchema = z.strictObject({ enabled: z.boolean() });
export const agentCredentialSchema = z.strictObject({
  id: z.string().uuid(),
  name: z.string(),
  createdAt: z.string().datetime(),
  lastUsedAt: z.string().datetime().nullable(),
});
export const agentSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  credentials: z.array(agentCredentialSchema),
  lastCheckedAt: z.string().datetime().nullable(),
  lastImportAt: z.string().datetime().nullable(),
  lastError: z.string().nullable(),
});
export const agentCredentialCreatedSchema = z.strictObject({
  credential: agentCredentialSchema,
  token: z.string(),
});
export const agentReceiptSchema = z.strictObject({
  imported: z.number().int().nonnegative(),
  alreadyReceived: z.number().int().nonnegative(),
  receivedAt: z.string().datetime(),
  entries: z.array(
    z.strictObject({
      id: z.string(),
      inboxId: z.string().uuid(),
      status: z.enum(["accepted", "already_received"]),
    }),
  ),
});
export type AgentSettings = z.infer<typeof agentSettingsSchema>;
export type AgentCredentialCreated = z.infer<typeof agentCredentialCreatedSchema>;
export type AgentReceipt = z.infer<typeof agentReceiptSchema>;
