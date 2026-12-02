import { protectCheckpoint } from "./checkpoints";
import type { LedgerDatabase } from "../db/sqlite";
import {
  MAX_BACKUP_BYTES,
  backupCounts,
  backupEnvelope,
  parseBackup,
  validateBackup,
  type RestoreRequest,
} from "../../shared/backup";
import { snapshotFingerprint, type LedgerSnapshot } from "../../shared/snapshot";
import { toPaise } from "../../shared/money";
import { loadSnapshotWithState, loadRestoreState, loadLedgerSummary } from "../db/repository";
import { ApiError } from "./errors";
import { transactionDateTimestamp } from "../db/transaction-time";

export async function exportBackup(binding: LedgerDatabase) {
  const { snapshot } = await loadSnapshotWithState(binding);
  // Stored rows have already passed the database's posting and ledger constraints.
  // Re-running the migration and restore validators on every export wastes CPU.
  const counts = backupCounts(snapshot);
  if (
    counts.accounts > 2000 ||
    counts.people > 2000 ||
    counts.categories > 2000 ||
    counts.transactions > 20000 ||
    counts.allocations > 100000
  )
    throw new ApiError(400, "This ledger exceeds the supported backup record counts.");
  const backup = backupEnvelope(snapshot);
  if (new TextEncoder().encode(JSON.stringify(backup)).byteLength > MAX_BACKUP_BYTES)
    throw new ApiError(400, "This ledger exceeds the 8 MiB backup limit.");
  return backup;
}
export async function previewRestore(binding: LedgerDatabase, input: unknown) {
  const backup = validatedBackup(input);
  return { ...(await loadLedgerSummary(binding)), incoming: backupCounts(backup.data) };
}
function validatedBackup(input: unknown) {
  try {
    return parseBackup(input);
  } catch (error) {
    throw new ApiError(
      400,
      error instanceof Error && !("issues" in error)
        ? error.message
        : "This file is not a valid supported Money Manager backup.",
    );
  }
}

// Bounded JSON inserts keep large restores efficient and limit intermediate memory.
const MAX_CHUNK_BYTES = 512 * 1024;
function jsonChunks(rows: unknown[][]) {
  const chunks: string[] = [];
  let parts: string[] = [],
    bytes = 2;
  const encoder = new TextEncoder();
  for (const row of rows) {
    const json = JSON.stringify(row),
      size = encoder.encode(json).byteLength;
    if (size + 2 > MAX_CHUNK_BYTES) throw new ApiError(400, "A backup record exceeds the supported size.");
    if (bytes + size + (parts.length ? 1 : 0) > MAX_CHUNK_BYTES) {
      chunks.push(`[${parts.join(",")}]`);
      parts = [];
      bytes = 2;
    }
    bytes += size + (parts.length ? 1 : 0);
    parts.push(json);
  }
  if (parts.length) chunks.push(`[${parts.join(",")}]`);
  return chunks;
}
function ledgerRows(snapshot: LedgerSnapshot): unknown[][] {
  let order = 0;
  const rows: unknown[][] = [
    ...snapshot.accounts.map((record) => [
      record.id,
      "asset",
      record.name,
      record.kind,
      record.detail ?? null,
      null,
      toPaise(record.openingBalance),
      record.openedOn,
      record.archived ? 1 : 0,
      order++,
    ]),
    ...snapshot.people.map((record) => [
      record.id,
      "person",
      record.name,
      null,
      null,
      null,
      toPaise(record.openingBalance),
      record.openedOn,
      record.archived ? 1 : 0,
      order++,
    ]),
  ];
  const categories = snapshot.categories.map((record) => ({ record, order: order++ }));
  const children = new Map<string, typeof categories>();
  const ordered = categories.filter(({ record }) => !record.parentId);
  for (const category of categories) {
    if (!category.record.parentId) continue;
    const siblings = children.get(category.record.parentId) ?? [];
    siblings.push(category);
    children.set(category.record.parentId, siblings);
  }
  // Topological insertion is linear; the original display order stays in sort_order.
  for (let index = 0; index < ordered.length; index++) {
    const { record, order: sortOrder } = ordered[index];
    rows.push([
      record.id,
      record.kind,
      record.name,
      null,
      null,
      record.parentId,
      0,
      null,
      record.archived ? 1 : 0,
      sortOrder,
    ]);
    ordered.push(...(children.get(record.id) ?? []));
  }
  return rows;
}
export async function restoreBackup(binding: LedgerDatabase, input: RestoreRequest) {
  let backup;
  try {
    backup = validateBackup(input.backup);
  } catch {
    throw new ApiError(400, "This file contains inconsistent ledger records.");
  }
  const hash = await snapshotFingerprint(backup.data);
  const state = await loadRestoreState(binding);
  if (state.lastRestoreId === input.requestId) {
    const { snapshot: current, state: latest } = await loadSnapshotWithState(binding);
    if (
      latest.lastRestoreId === input.requestId &&
      latest.lastRestoreHash === hash &&
      latest.lastRestoreRevision === latest.revision
    )
      return current;
    throw new ApiError(
      409,
      "This restore was already applied and the ledger has changed. Review the backup again before replacing it.",
    );
  }
  if (state.revision !== input.expectedRevision)
    throw new ApiError(409, "Your ledger changed after review. Review the backup again before replacing it.");
  const protection = await protectCheckpoint(binding, "0001-01-01");
  const peopleIds = new Set(backup.data.people.map((person) => person.id));
  const hasPortalGrants = await binding
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'portal_grants'")
    .first();
  const preservedGrants = hasPortalGrants
    ? (
        await binding
          .prepare("SELECT client_id, ledger_id FROM portal_grants")
          .all<{ client_id: string; ledger_id: string }>()
      ).results
        .filter((row) => peopleIds.has(row.ledger_id))
        .map((row) => [row.client_id, row.ledger_id])
    : [];
  const statements = [
    binding
      .prepare(
        "UPDATE ledger_state SET revision = CASE WHEN revision = ? THEN revision ELSE -1 END WHERE id = 1",
      )
      .bind(input.expectedRevision),
    // Retain readable history but prevent old events from rewriting a restored ledger.
    binding.prepare("UPDATE transaction_history_state SET epoch = epoch + 1 WHERE id = 1"),
    binding.prepare("DELETE FROM transactions"),
    binding.prepare("DELETE FROM inbox_entries"),
    // The parent foreign key is RESTRICT; detach all categories before removing ledgers.
    binding.prepare("UPDATE ledgers SET parent_id = NULL WHERE parent_id IS NOT NULL"),
    binding.prepare("DELETE FROM ledgers"),
  ];
  const insertJson = (table: string, columns: string, count: number, rows: unknown[][]) => {
    const extracts = Array.from({ length: count }, (_, index) => `json_extract(value, '$[${index}]')`).join(
      ",",
    );
    // Table/column identifiers are fixed literals below. User data is only bound JSON.
    for (const chunk of jsonChunks(rows))
      statements.push(
        binding
          .prepare(
            `INSERT INTO ${table} (${columns}) SELECT ${extracts} FROM json_each(?) ORDER BY CAST(key AS INTEGER)`,
          )
          .bind(chunk),
      );
  };
  insertJson(
    "ledgers",
    "id,kind,name,account_kind,detail,parent_id,opening_balance_paise,opened_on,archived,sort_order",
    10,
    ledgerRows(backup.data),
  );
  if (preservedGrants.length) {
    for (const chunk of jsonChunks(preservedGrants)) {
      statements.push(
        binding
          .prepare(
            `INSERT OR IGNORE INTO portal_grants (client_id, ledger_id)
             SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
             FROM json_each(?)
             WHERE EXISTS (SELECT 1 FROM portal_clients WHERE id = json_extract(value, '$[0]'))`,
          )
          .bind(chunk),
      );
    }
  }
  insertJson(
    "transactions",
    "id,date,type,description,note,source,account_id,to_account_id,modified_at",
    9,
    backup.data.transactions.map((tx) => [
      tx.id,
      tx.date,
      tx.type,
      tx.description,
      tx.note ?? null,
      tx.source,
      tx.accountId,
      tx.toAccountId ?? null,
      transactionDateTimestamp(tx.date),
    ]),
  );
  insertJson(
    "journal_lines",
    "transaction_id,position,ledger_id,debit_paise,credit_paise",
    5,
    backup.data.transactions.flatMap((tx) =>
      tx.lines.map((line, position) => [
        tx.id,
        position,
        line.ledgerId,
        toPaise(line.debit),
        toPaise(line.credit),
      ]),
    ),
  );
  statements.push(
    binding.prepare("UPDATE transactions SET posted = 1 WHERE posted = 0"),
    binding
      .prepare(
        "INSERT INTO bootstrap (id,fingerprint,applied_at) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET fingerprint=excluded.fingerprint, applied_at=excluded.applied_at",
      )
      .bind(hash, new Date().toISOString()),
  );
  try {
    await protection.batch(statements, [
      binding
        .prepare(
          "UPDATE ledger_state SET last_restore_id=?, last_restore_hash=?, last_restore_revision=revision WHERE id=1",
        )
        .bind(input.requestId, hash),
    ]);
  } catch (error) {
    // Catch a concurrent change between the consistent read and the atomic write guard.
    const latest = await binding
      .prepare("SELECT revision FROM ledger_state WHERE id=1")
      .first<number>("revision");
    if (latest !== input.expectedRevision)
      throw new ApiError(
        409,
        "Your ledger changed after review. Review the backup again before replacing it.",
      );
    throw error;
  }
  return backup.data;
}
