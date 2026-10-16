import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { env } from "./runtime";
import { SqliteDatabase } from "../db/sqlite";
import { migrateDatabase } from "../db/migrate";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadRestoreState, loadSnapshot } from "../db/repository";
import { transactionDateTimestamp } from "../db/transaction-time";
import { fixture } from "../../src/test/fixtures/ledger";
import { deleteTransaction, saveTransaction } from "../api/ledger";
import { listTransactionHistory, undoTransactionHistory } from "../api/history";
import { exportBackup, previewRestore, restoreBackup } from "../api/backup";
import type { Transaction } from "../../src/types";

const original = fixture.transactions.find((tx) => tx.type === "expense")!;
const draft = (tx: Transaction) => {
  const { id, date, type, description, note, accountId, toAccountId, lines } = tx;
  return { id, date, type, description, note, accountId, toAccountId, lines };
};
const modified = (id: string, db = env.DB) =>
  db.prepare("SELECT modified_at FROM transactions WHERE id=?").bind(id).first<string>("modified_at");
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});
afterEach(() => vi.useRealTimers());

it("initializes historical snapshots from midnight India time without changing public data", async () => {
  expect(await modified(original.id)).toBe("2026-09-25T18:30:00.000Z");
  const snapshot = await loadSnapshot(env.DB);
  expect(snapshot.transactions.find((tx) => tx.id === original.id)).not.toHaveProperty("modifiedAt");
  expect(snapshot.transactions.find((tx) => tx.id === original.id)).not.toHaveProperty("modified_at");
  const backup = await exportBackup(env.DB);
  expect(backup.data.transactions.find((tx) => tx.id === original.id)).not.toHaveProperty("modified_at");
});

it("timestamps additions, actual edits and undo but preserves time on no-op saves and retries", async () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  const setTime = (offset: number) => {
    vi.setSystemTime(start + offset);
    return new Date().toISOString();
  };
  const createdAt = setTime(1000);
  const input = draft({ ...original, id: "tx_internal_time" });
  await saveTransaction(env.DB, input, "create");
  expect(await modified(input.id)).toBe(createdAt);
  expect((await listTransactionHistory(env.DB)).entries[0].occurredAt).toBe(createdAt);
  setTime(2000);
  await saveTransaction(env.DB, input, "create");
  await saveTransaction(env.DB, input, "update");
  expect(await modified(input.id)).toBe(createdAt);
  expect((await listTransactionHistory(env.DB)).entries).toHaveLength(1);
  const editedAt = setTime(3000);
  await saveTransaction(env.DB, { ...input, description: "Edited" }, "update");
  expect(await modified(input.id)).toBe(editedAt);
  const edit = (await listTransactionHistory(env.DB)).entries[0];
  expect(edit.occurredAt).toBe(editedAt);
  const undoneAt = setTime(4000);
  await undoTransactionHistory(env.DB, edit.id);
  expect(await modified(input.id)).toBe(undoneAt);
  expect((await listTransactionHistory(env.DB)).entries[0].occurredAt).toBe(undoneAt);
  setTime(5000);
  await deleteTransaction(env.DB, input.id);
  const deletion = (await listTransactionHistory(env.DB)).entries[0];
  const restoredAt = setTime(6000);
  await undoTransactionHistory(env.DB, deletion.id);
  expect(await modified(input.id)).toBe(restoredAt);
});

it("sets the timestamp on Inbox approval and retains it on approval retry", async () => {
  const inboxId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO inbox_entries (id,date,amount_paise,account_id,direction,narration_hint,received_at) VALUES (?,?,?,?,?,?,?)",
  )
    .bind(inboxId, original.date, 1001, original.accountId, "debit", "Hint", new Date().toISOString())
    .run();
  const input = draft({ ...original, id: `tx_${inboxId}` });
  const before = Date.now();
  await saveTransaction(env.DB, input, "create", inboxId);
  const time = await modified(input.id);
  expect(Date.parse(time!)).toBeGreaterThanOrEqual(before);
  expect((await listTransactionHistory(env.DB)).entries[0].occurredAt).toBe(time);
  await saveTransaction(env.DB, input, "create", inboxId);
  expect(await modified(input.id)).toBe(time);
});

it("rolls back the metadata with a rejected financial change", async () => {
  const before = await modified(original.id);
  await env.DB.exec(
    "CREATE TRIGGER reject_metadata_test BEFORE INSERT ON transaction_history BEGIN SELECT RAISE(ABORT,'Test rejection'); END;",
  );
  await expect(
    saveTransaction(env.DB, draft({ ...original, description: "Rejected" }), "update"),
  ).rejects.toThrow();
  expect(await modified(original.id)).toBe(before);
  expect((await loadSnapshot(env.DB, original.id)).transactions[0].description).toBe(original.description);
});

it("uses transaction date fallback when restoring JSON that has no internal metadata", async () => {
  const backup = await exportBackup(env.DB);
  await saveTransaction(env.DB, draft({ ...original, description: "Later edit" }), "update");
  expect(await modified(original.id)).not.toBe(transactionDateTimestamp(original.date));
  const preview = await previewRestore(env.DB, backup);
  await restoreBackup(env.DB, {
    backup,
    confirm: "REPLACE",
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
  });
  expect(await modified(original.id)).toBe(transactionDateTimestamp(original.date));
});

it("sorts history by timestamp then ID and paginates without gaps when timestamps differ from IDs", async () => {
  const base = Date.now() - 60 * 60 * 1000;
  const expected = Array.from({ length: 35 }, (_, i) => ({
    id: i + 1,
    time: new Date(base + ((i * 17) % 20) * 1000).toISOString(),
  }));
  await env.DB.batch(
    expected.map(({ time }) =>
      env.DB.prepare(
        `INSERT INTO transaction_history
    (transaction_id,action,occurred_at,before_json,after_json,ledger_names_json,epoch)
    VALUES (?,'update',?,?,?,'{}',0)`,
      ).bind(original.id, time, JSON.stringify(original), JSON.stringify(original)),
    ),
  );
  expected.sort((a, b) => b.time.localeCompare(a.time) || b.id - a.id);
  const first = await listTransactionHistory(env.DB);
  const second = await listTransactionHistory(env.DB, first.nextCursor!);
  expect([...first.entries, ...second.entries].map((entry) => entry.id)).toEqual(
    expected.map((entry) => entry.id),
  );
  expect(first.entries).toHaveLength(30);
  expect(second.nextCursor).toBeNull();
});

it("upgrades existing posted transactions without changing financial data, revision or history", async () => {
  const legacy = new SqliteDatabase(":memory:");
  try {
    const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
    legacy.atomic(() => {
      legacy.connection.exec(
        "CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
      );
      for (const name of readdirSync(directory)
        .filter((name) => /^\d+.*\.sql$/.test(name) && name < "0011")
        .sort()) {
        const sql = readFileSync(`${directory}/${name}`, "utf8");
        legacy.connection.exec(sql);
        legacy.connection
          .prepare("INSERT INTO schema_migrations VALUES (?,?,?)")
          .run(name, createHash("sha256").update(sql).digest("hex"), new Date().toISOString());
      }
      legacy.connection.exec(`
        INSERT INTO ledgers (id,kind,name,account_kind,opened_on,sort_order) VALUES ('acc_hdfc','asset','HDFC','bank','2026-04-01',0);
        INSERT INTO ledgers (id,kind,name,sort_order) VALUES ('exp_others','expense','Others',1);
        INSERT INTO transactions (id,date,type,description,source,account_id) VALUES ('tx_legacy','2026-09-26','expense','Lunch','import','acc_hdfc');
        INSERT INTO journal_lines VALUES ('tx_legacy',0,'exp_others',1001,0),('tx_legacy',1,'acc_hdfc',0,1001);
        UPDATE transactions SET posted=1 WHERE id='tx_legacy';
      `);
    });
    const before = await loadSnapshot(legacy);
    const revision = (await loadRestoreState(legacy)).revision;
    migrateDatabase(legacy);
    expect(await modified("tx_legacy", legacy)).toBe("2026-09-25T18:30:00.000Z");
    expect(await loadSnapshot(legacy)).toEqual(before);
    expect((await loadRestoreState(legacy)).revision).toBe(revision);
    expect((await listTransactionHistory(legacy)).entries).toHaveLength(0);
    await expect(
      legacy.prepare("UPDATE transactions SET description='Invalid direct edit' WHERE id='tx_legacy'").run(),
    ).rejects.toThrow();
    migrateDatabase(legacy);
    expect(await modified("tx_legacy", legacy)).toBe("2026-09-25T18:30:00.000Z");
  } finally {
    legacy.close();
  }
});
