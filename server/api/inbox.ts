import { getCurrentCheckpointDate } from "./checkpoints";
import type { LedgerDatabase } from "../db/sqlite";
import { asc, eq } from "drizzle-orm";
import { inboxSubmissionSchema, inboxClearSchema } from "../../shared/inbox";
import { fromPaise, toPaise } from "../../shared/money";
import { createDatabase } from "../db/client";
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
      // eslint-disable-next-line no-control-regex
      narrationHint: entry.narration.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, " "),
      bankReference: entry.bankReference,
      receivedAt,
    };
  });
  return rows;
}

export async function listInbox(binding: LedgerDatabase) {
  const checkpointDate = await getCurrentCheckpointDate(binding);
  const rows = await createDatabase(binding)
    .select()
    .from(inboxEntries)
    .orderBy(asc(inboxEntries.date), asc(inboxEntries.receivedAt), asc(inboxEntries.id));
  return rows.map(({ amountPaise, bankReference, ...row }) => ({
    ...row,
    amount: fromPaise(amountPaise),
    ...(bankReference ? { bankReference } : {}),
    ...(checkpointDate && row.date <= checkpointDate ? { reconciledThrough: checkpointDate } : {}),
  }));
}

/** Clear pending entries while retaining durable agent delivery receipts. */
export async function clearInbox(binding: LedgerDatabase, body: unknown) {
  const { ids } = inboxClearSchema.parse(body);
  await binding
    .prepare("DELETE FROM inbox_entries WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(ids))
    .run();
}
