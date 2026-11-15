import type { LedgerDatabase } from "../db/sqlite";
import { prepareInboxRows } from "../api/inbox";
import { createDatabase, prepareQuery } from "../db/client";
import { inboxEntries } from "../db/schema";
export async function ingestInbox(binding: LedgerDatabase, body: unknown) {
  const rows = await prepareInboxRows(binding, body);
  const db = createDatabase(binding);
  await binding.batch(rows.map((row) => prepareQuery(binding, db.insert(inboxEntries).values(row))));
  return { imported: rows.length, alreadyImported: false };
}
