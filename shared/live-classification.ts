import { z } from "zod/v4";
import { rawIngestListPageSchema } from "./raw-ingest";

export const classificationProviderTimeoutMs = 90_000;

export const classifierSettingsWriteSchema = z.strictObject({
  enabled: z.boolean(),
  baseUrl: z.string().trim().max(512),
  model: z.string().trim().max(200),
  apiKey: z
    .string()
    .trim()
    .min(8)
    .max(512)
    .regex(/^[!-~]+$/)
    .optional(),
});
export const classifierSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  baseUrl: z.string(),
  model: z.string(),
  maskedKey: z.string().nullable(),
});
export type ClassifierSettings = z.infer<typeof classifierSettingsSchema>;
export type ClassifierSettingsWrite = z.infer<typeof classifierSettingsWriteSchema>;

export const classificationStatusSchema = z.enum(["processed", "ignored", "pending", "error"]);
export type ClassificationStatus = z.infer<typeof classificationStatusSchema>;
export const classificationActivitySchema = rawIngestListPageSchema.extend({
  pendingCount: z.number().int().nonnegative(),
  canClassify: z.boolean(),
  lastStatus: classificationStatusSchema.nullable(),
  lastError: z.string().nullable(),
  lastFinishedAt: z.string().datetime().nullable(),
});
export type ClassificationActivity = z.infer<typeof classificationActivitySchema>;
