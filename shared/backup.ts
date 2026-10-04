import { z } from "zod/v4";
import {
  calendarDate,
  accountResponseSchema,
  personResponseSchema,
  categoryResponseSchema,
  transactionResponseSchema,
  rupees,
} from "./contracts";
import { normalizeSnapshot, normalizeParsedSnapshot, type LedgerSnapshot } from "./snapshot";

export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;
export const backupSnapshotSchema = z.strictObject({
  accounts: z.array(accountResponseSchema).max(2000),
  people: z.array(personResponseSchema).max(2000),
  categories: z.array(categoryResponseSchema).max(2000),
  transactions: z.array(transactionResponseSchema).max(20000),
});
export const backupSchema = z.strictObject({
  app: z.literal("money-manager-backup"),
  version: z.literal(1),
  currency: z.literal("INR"),
  timezone: z.literal("Asia/Kolkata"),
  exportedOn: calendarDate,
  exportedAt: z.iso.datetime({ offset: true }).optional(),
  data: backupSnapshotSchema,
});
const legacyBackupSchema = z.strictObject({
  app: z.literal("money-manager-local-ledger"),
  exportedFor: calendarDate,
  ...backupSnapshotSchema.shape,
  transactions: z.array(transactionResponseSchema.safeExtend({ grossAmount: rupees.optional() })).max(20000),
});
export type LedgerBackup = z.infer<typeof backupSchema>;

/** Restore is stricter than the original migration: accept only complete app backups. */
export function parseBackup(input: unknown): LedgerBackup {
  const legacy =
    typeof input === "object" &&
    input !== null &&
    "app" in input &&
    input.app === "money-manager-local-ledger";
  let backup: LedgerBackup;
  if (legacy) {
    const { exportedFor, accounts, people, categories, transactions } = legacyBackupSchema.parse(input);
    const data = { accounts, people, categories, transactions };
    backup = {
      app: "money-manager-backup",
      version: 1,
      currency: "INR",
      timezone: "Asia/Kolkata",
      exportedOn: exportedFor,
      data,
    };
  } else backup = backupSchema.parse(input);
  return validateBackup(backup);
}

export function validateBackup(backup: LedgerBackup): LedgerBackup {
  const data = normalizeParsedSnapshot(backup.data);
  const ledgers = new Map([...data.accounts, ...data.people].map((record) => [record.id, record]));
  const categories = new Map(data.categories.map((record) => [record.id, record]));
  for (const category of data.categories) {
    if (!category.archived && category.parentId && categories.get(category.parentId)?.archived)
      throw new Error("An active category cannot have an archived parent.");
  }
  let lines = 0;
  for (const tx of data.transactions) {
    lines += tx.lines.length;
    for (const line of tx.lines) {
      const ledger = ledgers.get(line.ledgerId);
      if (ledger && tx.date < ledger.openedOn)
        throw new Error("A transaction cannot predate its ledger's opening date.");
    }
  }
  if (lines > 100000) throw new Error("This backup exceeds the supported allocation count.");
  return { ...backup, data };
}
export function backupCounts(data: LedgerSnapshot) {
  return {
    accounts: data.accounts.length,
    people: data.people.length,
    categories: data.categories.length,
    transactions: data.transactions.length,
    allocations: data.transactions.reduce((sum, tx) => sum + tx.lines.length, 0),
    archived: [...data.accounts, ...data.people, ...data.categories].filter((record) => record.archived)
      .length,
  };
}
const countsSchema = z.strictObject({
  accounts: z.number().int().nonnegative(),
  people: z.number().int().nonnegative(),
  categories: z.number().int().nonnegative(),
  transactions: z.number().int().nonnegative(),
  allocations: z.number().int().nonnegative(),
  archived: z.number().int().nonnegative(),
});
export const revisionSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const restorePreviewSchema = z.strictObject({
  revision: revisionSchema,
  current: countsSchema,
  incoming: countsSchema,
});
export type RestorePreview = z.infer<typeof restorePreviewSchema>;
export const restoreRequestSchema = z.strictObject({
  backup: backupSchema,
  expectedRevision: revisionSchema,
  requestId: z.uuid(),
  confirm: z.literal("REPLACE"),
});
export type RestoreRequest = z.infer<typeof restoreRequestSchema>;

/** Add metadata to an already validated snapshot, such as a constrained D1 read. */
export function backupEnvelope(data: LedgerSnapshot, now = new Date()): LedgerBackup {
  const exportedOn = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return {
    app: "money-manager-backup",
    version: 1,
    currency: "INR",
    timezone: "Asia/Kolkata",
    exportedAt: now.toISOString(),
    exportedOn,
    data,
  };
}
export function createBackup(data: LedgerSnapshot, now = new Date()): LedgerBackup {
  return parseBackup(backupEnvelope(normalizeSnapshot(data), now));
}
