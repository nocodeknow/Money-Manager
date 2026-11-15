import { z } from "zod/v4";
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
      .array(z.string().min(1).max(120))
      .length(1, "Assign exactly one person ledger to this client."),
  })
  .refine((v) => !v.enabled || v.googleEnabled || v.passwordEnabled, "Enable at least one sign-in method.");
export type ClientWrite = z.infer<typeof clientWriteSchema>;
export type PortalClient = ClientWrite & {
  id: string;
  registered: boolean;
  passwordSet: boolean;
  inviteExpiresAt: string | null;
};
export type PortalStatement = {
  id: string;
  name: string;
  openedOn: string;
  openingBalance: number;
  closingBalance: number;
  entries: {
    id: string;
    date: string;
    description: string;
    debit: number;
    credit: number;
    balance: number;
  }[];
};
export type ClientSettings = { clients: PortalClient[]; ledgers: { id: string; name: string }[] };
