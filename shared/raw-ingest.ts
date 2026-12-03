import { z } from "zod/v4";

export const rawEventStatusSchema = z.enum(["pending", "processed", "ignored"]);
export type RawEventStatus = z.infer<typeof rawEventStatusSchema>;

export const rawIngestListQuerySchema = z.strictObject({
  status: rawEventStatusSchema.default("pending"),
  source: z.string().trim().min(1).max(64).optional(),
  cursor: z.string().min(1).max(256).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type RawIngestListQuery = z.infer<typeof rawIngestListQuerySchema>;

export const rawIngestEventItemSchema = z.strictObject({
  id: z.string(),
  source: z.string(),
  externalId: z.string(),
  receivedAt: z.string(),
  occurredAt: z.string().nullable(),
  sender: z.string().nullable(),
  subject: z.string().nullable(),
  bodyText: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  status: rawEventStatusSchema,
  processedAt: z.string().nullable(),
  inboxIds: z.array(z.string()).nullable(),
});
export type RawIngestEventItem = z.infer<typeof rawIngestEventItemSchema>;

export const rawIngestListPageSchema = z.strictObject({
  events: z.array(rawIngestEventItemSchema),
  nextCursor: z.string().nullable(),
});
export type RawIngestListPage = z.infer<typeof rawIngestListPageSchema>;

export const rawIngestAckSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1).max(128),
        status: z.enum(["processed", "ignored"]),
        inboxIds: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
      }),
    )
    .min(1)
    .max(100),
});
export type RawIngestAckInput = z.infer<typeof rawIngestAckSchema>;

export const rawIngestAckResultSchema = z.strictObject({
  updated: z.number().int().min(0),
  missingIds: z.array(z.string()),
});
export type RawIngestAckResult = z.infer<typeof rawIngestAckResultSchema>;

export const genericWebhookPayloadSchema = z.object({
  externalId: z.string().trim().min(1).max(256).optional(),
  occurredAt: z.string().trim().min(1).max(64).optional(),
  sender: z.string().trim().max(256).optional(),
  subject: z.string().trim().max(512).optional(),
  text: z.string().min(1).max(64_000),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
