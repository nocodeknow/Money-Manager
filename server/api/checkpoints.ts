import { createHash } from "node:crypto";
import type { LedgerDatabase, PreparedStatement } from "../db/sqlite";
import type { CheckpointPage, CheckpointWarning, CheckpointWrite } from "../../shared/checkpoints";
import { ApiError } from "./errors";

export class CheckpointWarningError extends ApiError {
  constructor(public warning: CheckpointWarning) {
    super(409, "This change affects reconciled books. Confirm checkpoint rollback to continue.");
  }
}
/** Reconciled-through date only; invalidated checkpoints never set the ingestion cutoff. */
export async function getCurrentCheckpointDate(db: LedgerDatabase): Promise<string | null> {
  const row = await db
    .prepare("SELECT MAX(date) AS date FROM reconciliation_checkpoints WHERE invalidated_at IS NULL")
    .first<{ date: string | null }>();
  return row?.date ?? null;
}
export async function listCheckpoints(db: LedgerDatabase): Promise<CheckpointPage> {
  const [rows, state] = await db.batch([
    db.prepare(`SELECT id,date,created_at AS createdAt,invalidated_at AS invalidatedAt,
      invalidated_from AS invalidatedFrom FROM reconciliation_checkpoints ORDER BY date DESC,created_at DESC,id DESC`),
    db.prepare("SELECT revision FROM ledger_state WHERE id=1"),
  ]);
  return {
    checkpoints: rows.results as unknown as CheckpointPage["checkpoints"],
    revision: Number(state.results[0].revision),
  };
}
function revisionGuard(db: LedgerDatabase, revision: number) {
  return db
    .prepare("UPDATE ledger_state SET revision=CASE WHEN revision=? THEN revision ELSE -1 END WHERE id=1")
    .bind(revision);
}
export async function createCheckpoint(db: LedgerDatabase, input: CheckpointWrite) {
  const page = await listCheckpoints(db);
  const existing = page.checkpoints.find((c) => c.id === input.id);
  if (existing) {
    if (existing.date !== input.date)
      throw new ApiError(409, "This checkpoint ID was already used for another date.");
    return page;
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  if (input.date > today) throw new ApiError(400, "A checkpoint cannot be in the future.");
  const current = page.checkpoints.find((c) => !c.invalidatedAt);
  if (current && input.date <= current.date)
    throw new ApiError(400, "Choose a date after the current checkpoint.");
  if (page.revision !== input.expectedRevision)
    throw new ApiError(409, "Your books changed. Refresh checkpoints and review before reconciling.");
  if (await db.prepare("SELECT id FROM inbox_entries WHERE date<=? LIMIT 1").bind(input.date).first())
    throw new ApiError(409, "Review or discard pending Inbox entries through this date before reconciling.");
  try {
    await db.batch([
      revisionGuard(db, input.expectedRevision),
      db
        .prepare(
          `UPDATE ledger_state SET revision=CASE WHEN NOT EXISTS
        (SELECT 1 FROM inbox_entries WHERE date<=?) THEN revision ELSE -1 END WHERE id=1`,
        )
        .bind(input.date),
      db
        .prepare("INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES(?,?,?)")
        .bind(input.id, input.date, new Date().toISOString()),
    ]);
  } catch {
    throw new ApiError(409, "Your books changed. Refresh checkpoints and review before reconciling.");
  }
  return listCheckpoints(db);
}

/** Both halves are included in the financial batch: failures preserve the checkpoint and books. */
export async function protectCheckpoint(
  db: LedgerDatabase,
  affectedDate?: string,
): Promise<{
  before: PreparedStatement[];
  after: PreparedStatement[];
}> {
  const page = await listCheckpoints(db);
  const valid = page.checkpoints.filter((c) => !c.invalidatedAt);
  const affected = affectedDate ? valid.filter((c) => c.date >= affectedDate) : [];
  const before = [revisionGuard(db, page.revision)];
  if (!affected.length) return { before, after: [] };
  const rollback = valid.find((c) => c.date < affectedDate!);
  const token = createHash("sha256")
    .update(
      JSON.stringify({
        revision: page.revision,
        checkpoint: valid[0].id,
        affectedDate,
        request: db.checkpointRequestKey ?? "",
      }),
    )
    .digest("hex");
  if (db.checkpointConfirmation !== token)
    throw new CheckpointWarningError({
      token,
      affectedDate: affectedDate!,
      currentDate: valid[0].date,
      rollbackDate: rollback?.date ?? null,
      invalidatedCount: affected.length,
    });
  return {
    before,
    after: [
      db
        .prepare(
          `UPDATE reconciliation_checkpoints
    SET invalidated_at=?,invalidated_from=? WHERE invalidated_at IS NULL AND date>=?`,
        )
        .bind(new Date().toISOString(), affectedDate!, affectedDate!),
    ],
  };
}

/** Request-local metadata; never mutate the shared SQLite connection. */
export function checkpointContext(
  db: LedgerDatabase,
  confirmation: string | undefined,
  requestKey: string,
): LedgerDatabase {
  return new Proxy(db, {
    get(target, key) {
      if (key === "checkpointConfirmation") return confirmation;
      if (key === "checkpointRequestKey") return requestKey;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Preserve Drizzle's result mapping while wrapping its writes in the same atomic batch. */
export function protectedDatabase(
  db: LedgerDatabase,
  protection: { before: PreparedStatement[]; after: PreparedStatement[] },
): LedgerDatabase {
  return new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (statements: PreparedStatement[]) => {
          const results = await target.batch([...protection.before, ...statements, ...protection.after]);
          return results.slice(protection.before.length, protection.before.length + statements.length);
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
