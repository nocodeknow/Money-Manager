import { z } from "zod/v4";
import { calendarDate, rupees } from "./contracts";
export const clientWriteSchema = z
  .strictObject({
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    name: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
    googleEnabled: z.boolean(),
    passwordEnabled: z.boolean(),
    ledgerIds: z
      .array(z.string().startsWith("per_").min(5).max(120))
      .length(1, "Assign exactly one person ledger to this client."),
  })
  .refine((v) => !v.enabled || v.googleEnabled || v.passwordEnabled, "Enable at least one sign-in method.");
export type ClientWrite = z.infer<typeof clientWriteSchema>;
// Read models allow historical/unassigned grants; writes still require exactly one ledger.
export const portalClientSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  googleEnabled: z.boolean(),
  passwordEnabled: z.boolean(),
  ledgerIds: z.array(z.string()),
  registered: z.boolean(),
  passwordSet: z.boolean(),
  inviteExpiresAt: z.string().nullable(),
});
export const portalStatementSchema = z.object({
  id: z.string(),
  name: z.string(),
  openedOn: calendarDate,
  openingBalance: rupees,
  closingBalance: rupees,
  entries: z.array(
    z.object({
      id: z.string(),
      date: calendarDate,
      description: z.string(),
      debit: rupees.nonnegative(),
      credit: rupees.nonnegative(),
      balance: rupees,
    }),
  ),
});
export const clientSettingsSchema = z.object({
  clients: z.array(portalClientSchema),
  ledgers: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const portalStatementsSchema = z.object({ statements: z.array(portalStatementSchema) });
export type PortalClient = z.infer<typeof portalClientSchema>;
export type PortalStatement = z.infer<typeof portalStatementSchema>;
export type ClientSettings = z.infer<typeof clientSettingsSchema>;
