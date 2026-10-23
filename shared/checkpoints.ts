import { z } from "zod/v4";
import { calendarDate } from "./contracts";

export const checkpointSchema = z.object({
  id: z.string().uuid(),
  date: calendarDate,
  createdAt: z.string(),
  invalidatedAt: z.string().nullable(),
  invalidatedFrom: calendarDate.nullable(),
});
export const checkpointPageSchema = z.object({
  checkpoints: z.array(checkpointSchema),
  revision: z.number().int().nonnegative(),
});
export const checkpointWriteSchema = z.strictObject({
  id: z.string().uuid(),
  date: calendarDate,
  expectedRevision: z.number().int().nonnegative(),
});
export const checkpointWarningSchema = z.object({
  token: z.string(),
  affectedDate: calendarDate,
  currentDate: calendarDate,
  rollbackDate: calendarDate.nullable(),
  invalidatedCount: z.number().int().positive(),
});
export type CheckpointPage = z.infer<typeof checkpointPageSchema>;
export type CheckpointWrite = z.infer<typeof checkpointWriteSchema>;
export type CheckpointWarning = z.infer<typeof checkpointWarningSchema>;
