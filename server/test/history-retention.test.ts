import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { beforeEach, expect, it } from "vitest";
import { env } from "./runtime";
import { SqliteDatabase, type LedgerDatabase } from "../db/sqlite";
import { migrateDatabase } from "../db/migrate";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadRestoreState, loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import { saveTransaction } from "../api/ledger";
import { listTransactionHistory, undoTransactionHistory } from "../api/history";
import { pruneTransactionHistory } from "../api/history-retention";
import { HISTORY_MAX_ENTRIES, transactionVersion } from "../../shared/history";
import type { Transaction } from "../../src/types";

const original = fixture.transactions.find((tx) => tx.type === "expense")!;
const changed = { ...original, description: "Corrected lunch" };
const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
const recent = new Date(Date.now() - 60 * 1000).toISOString();
function insert(
  db: LedgerDatabase,
  {
    at = recent,
    before = original,
    after = changed,
    undoOf = null,
    transactionId = original.id,
  }: {
    at?: string;
    before?: Transaction;
    after?: Transaction;
    undoOf?: number | null;
    transactionId?: string;
  } = {},
) {
  return db
    .prepare(
      `INSERT INTO transaction_history
    (transaction_id,action,occurred_at,before_json,after_json,ledger_names_json,undo_of,epoch)
    VALUES (?,?,?,?,?,'{"acc_hdfc":"HDFC","exp_others":"Others"}',?,0)`,
    )
    .bind(
      transactionId,
      undoOf ? "undo" : "update",
      at,
      JSON.stringify(before),
      JSON.stringify(after),
      undoOf,
    );
}
async function ids(db = env.DB) {
  return (
    await db.prepare("SELECT id FROM transaction_history ORDER BY id").all<{ id: number }>()
  ).results.map((row) => row.id);
}
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("removes history older than 30 days even when there are fewer than 1000 changes", async () => {
  await env.DB.batch([insert(env.DB, { at: old }), insert(env.DB), insert(env.DB, { at: old })]);
  const before = await loadSnapshot(env.DB);
  const revision = (await loadRestoreState(env.DB)).revision;
  await pruneTransactionHistory(env.DB);
  expect(await ids()).toEqual([2]);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect((await loadRestoreState(env.DB)).revision).toBe(revision);
  await pruneTransactionHistory(env.DB);
  expect(await ids()).toEqual([2]);
});

it("keeps the latest 1000 recent changes and enforces the cap on the next save", async () => {
  await env.DB.batch(Array.from({ length: HISTORY_MAX_ENTRIES + 5 }, () => insert(env.DB)));
  await pruneTransactionHistory(env.DB);
  const retained = await ids();
  expect(retained).toHaveLength(HISTORY_MAX_ENTRIES);
  expect(retained[0]).toBe(6);
  expect(retained.at(-1)).toBe(1005);
  const { id, date, type, accountId, lines } = original;
  await saveTransaction(
    env.DB,
    { id, date, type, accountId, lines, description: changed.description },
    "update",
  );
  const afterSave = await ids();
  expect(afterSave).toHaveLength(HISTORY_MAX_ENTRIES);
  expect(afterSave[0]).toBe(7);
  expect(afterSave.at(-1)).toBe(1006);
  expect((await listTransactionHistory(env.DB)).entries[0].after?.description).toBe(changed.description);
});

it("allows a retained undo entry to outlive its expired target and still be undone", async () => {
  await env.DB.batch([
    insert(env.DB, { at: old }),
    insert(env.DB, { before: changed, after: original, undoOf: 1 }),
  ]);
  const page = await listTransactionHistory(env.DB);
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({ id: 2, undoOf: 1, canUndo: true });
  await undoTransactionHistory(env.DB, 2);
  const current = (await loadSnapshot(env.DB, original.id)).transactions[0];
  expect(transactionVersion(current)).toBe(transactionVersion(changed));
  expect((await listTransactionHistory(env.DB)).entries[0]).toMatchObject({ action: "undo", undoOf: 2 });
  expect((await env.DB.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
});

it("does not let expired undo requests change the ledger or reuse expired history IDs", async () => {
  await insert(env.DB, { at: old }).run();
  const before = await loadSnapshot(env.DB);
  await expect(undoTransactionHistory(env.DB, 1)).rejects.toMatchObject({ status: 404 });
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(await ids()).toEqual([]);
  await insert(env.DB).run();
  expect(await ids()).toEqual([2]);
});

it("prunes before reads so pagination never exposes expired or excess entries", async () => {
  await env.DB.batch([
    insert(env.DB, { at: old }),
    ...Array.from({ length: HISTORY_MAX_ENTRIES + 1 }, () => insert(env.DB)),
  ]);
  const first = await listTransactionHistory(env.DB);
  expect(await ids()).toHaveLength(HISTORY_MAX_ENTRIES);
  const second = await listTransactionHistory(env.DB, first.nextCursor!);
  expect(first.entries).toHaveLength(30);
  expect(second.entries).toHaveLength(30);
  expect(new Set([...first.entries, ...second.entries].map((entry) => entry.id)).size).toBe(60);
  expect(first.entries.every((entry) => entry.occurredAt === recent)).toBe(true);
});

it("upgrades existing linked undo history without losing data or reusing sequence IDs", async () => {
  const legacy = new SqliteDatabase(":memory:");
  try {
    const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
    legacy.atomic(() => {
      legacy.connection.exec(
        "CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
      );
      for (const name of readdirSync(directory)
        .filter((name) => /^\d+.*\.sql$/.test(name) && name < "0010")
        .sort()) {
        const sql = readFileSync(`${directory}/${name}`, "utf8");
        legacy.connection.exec(sql);
        legacy.connection
          .prepare("INSERT INTO schema_migrations VALUES (?,?,?)")
          .run(name, createHash("sha256").update(sql).digest("hex"), new Date().toISOString());
      }
    });
    // This upgrade test needs only history rows; avoid using current bootstrap code on an older schema.
    await legacy.batch([insert(legacy), insert(legacy, { before: changed, after: original, undoOf: 1 })]);
    const before = await loadSnapshot(legacy);
    migrateDatabase(legacy);
    expect(await ids(legacy)).toEqual([1, 2]);
    expect(await loadSnapshot(legacy)).toEqual(before);
    expect(legacy.connection.prepare("PRAGMA foreign_keys").get()!.foreign_keys).toBe(1);
    await insert(legacy).run();
    expect(await ids(legacy)).toEqual([1, 2, 3]);
    await expect(legacy.prepare("DELETE FROM transaction_history WHERE id=2").run()).rejects.toThrow();
    await expect(
      legacy.prepare("UPDATE transaction_history SET after_json=NULL WHERE id=2").run(),
    ).rejects.toThrow();
  } finally {
    legacy.close();
  }
});
