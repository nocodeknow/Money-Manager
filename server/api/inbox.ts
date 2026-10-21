import type { LedgerDatabase } from "../db/sqlite";
import { asc, eq } from "drizzle-orm";
import { inboxSubmissionSchema } from "../../shared/inbox";
import { fromPaise, toPaise } from "../../shared/money";
import { createDatabase, prepareQuery } from "../db/client";
import { inboxEntries, ledgers } from "../db/schema";
import { ApiError } from "./errors";

export async function prepareInboxRows(binding: LedgerDatabase, body: unknown) {
  const parsed = inboxSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const row =
      issue.path[0] === "entries" && typeof issue.path[1] === "number" ? `Entry ${issue.path[1] + 1}: ` : "";
    throw new ApiError(400, `${row}${issue.message} Nothing was imported.`);
  }
  const db = createDatabase(binding);
  const accounts = await db.select().from(ledgers).where(eq(ledgers.kind, "asset"));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const receivedAt = new Date().toISOString();
  const rows = parsed.data.entries.map((entry, index) => {
    const matches = accounts.filter((a) => a.name === entry.account && !a.archived);
    const account = matches[0];
    if (matches.length !== 1)
      throw new ApiError(
        400,
        `Entry ${index + 1}: Account must exactly match one active account. Nothing was imported.`,
      );
    if (entry.date > today || entry.date < account.openedOn!)
      throw new ApiError(
        400,
        `Entry ${index + 1}: Date must be between the account opening date and today. Nothing was imported.`,
      );
    return {
      id: crypto.randomUUID(),
      date: entry.date,
      amountPaise: toPaise(entry.amount),
      accountId: account.id,
      direction: entry.direction,
      narrationHint: entry.narration,
      receivedAt,
    };
  });
  return rows;
}

export async function ingestInbox(binding: LedgerDatabase, body: unknown, hash?: string) {
  const rows = await prepareInboxRows(binding, body);
  const db = createDatabase(binding);
  // Validate everything first, then persist the entire submission atomically.
  if (!hash) {
    await binding.batch(rows.map((row) => prepareQuery(binding, db.insert(inboxEntries).values(row))));
    return { imported: rows.length, alreadyImported: false };
  }
  const owner = crypto.randomUUID();
  const result = await binding.batch([
    binding
      .prepare("INSERT OR IGNORE INTO inbox_sheet_receipts (hash, owner) VALUES (?, ?)")
      .bind(hash, owner),
    ...rows.map((row) =>
      binding
        .prepare(
          `INSERT INTO inbox_entries (id, date, amount_paise, account_id, direction, narration_hint, received_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM inbox_sheet_receipts WHERE hash = ? AND owner = ?)`,
        )
        .bind(
          row.id,
          row.date,
          row.amountPaise,
          row.accountId,
          row.direction,
          row.narrationHint,
          row.receivedAt,
          hash,
          owner,
        ),
    ),
  ]);
  const imported = result[0].meta.changes > 0;
  return { imported: imported ? rows.length : 0, alreadyImported: !imported };
}

export async function listInbox(binding: LedgerDatabase) {
  const rows = await createDatabase(binding)
    .select()
    .from(inboxEntries)
    .orderBy(asc(inboxEntries.date), asc(inboxEntries.receivedAt), asc(inboxEntries.id));
  return rows.map(({ amountPaise, ...row }) => ({ ...row, amount: fromPaise(amountPaise) }));
}

/** Reset pending imports and sheet receipts together so the same sheet can sync again. */
export async function clearInbox(binding: LedgerDatabase) {
  await binding.batch([
    binding.prepare("DELETE FROM inbox_entries"),
    binding.prepare("DELETE FROM inbox_sheet_receipts"),
  ]);
}
