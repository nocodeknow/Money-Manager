import { createAgentCredential, importAgentInbox } from "../api/agent-import";
import { expect, it } from "vitest";
import { env } from "./runtime";
import { SqliteDatabase } from "../db/sqlite";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import { cloudflareExport, databaseManifest, restoreCloudflareSql } from "../../scripts/cloudflare-export";

it("preserves all tables, timestamps, checkpoint history, Inbox state and SQL guards", async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  await env.DB.prepare("INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES(?,?,?)")
    .bind("checkpoint_test", "2026-09-01", "2026-10-01T10:00:00Z")
    .run();
  await env.DB.prepare(
    "INSERT INTO transaction_history(transaction_id,action,occurred_at,after_json,ledger_names_json,epoch) VALUES(?,?,?,?,?,?)",
  )
    .bind("tx_test", "create", new Date().toISOString(), '{"text":"quoted \' line\\n"}', "{}", 0)
    .run();
  await env.DB.prepare(
    "INSERT INTO transaction_history(id,transaction_id,action,occurred_at,after_json,ledger_names_json,epoch) VALUES(?,?,?,?,?,?,?)",
  )
    .bind(10, "tx_second", "create", new Date().toISOString(), '{"text":"second row"}', "{}", 0)
    .run();
  await env.DB.prepare(
    "INSERT INTO inbox_entries(id,date,amount_paise,account_id,direction,narration_hint,received_at) VALUES(?,?,?,?,?,?,?)",
  )
    .bind(
      "12345678-1234-4234-8234-123456789012",
      "2026-09-29",
      100,
      "acc_hdfc",
      "debit",
      "Pending",
      "2026-10-01T10:00:00Z",
    )
    .run();
  await env.DB.prepare("UPDATE ledgers SET detail=? WHERE id='acc_hdfc'")
    .bind("Quote ' and newline\n and NUL\0 retained")
    .run();
  const credential = await createAgentCredential(env.DB, { name: "Gemini" }, "owner@example.test");
  await importAgentInbox(env.DB, credential.credential.id, {
    version: 1,
    source: "gmail:primary",
    entries: [
      {
        id: "message-1:transaction-1",
        date: "2026-10-03",
        amount: 10,
        account: "HDFC",
        direction: "debit",
        narration: "Synthetic alert",
      },
    ],
  });
  const exported = cloudflareExport(env.DB);
  const restored = new SqliteDatabase(":memory:");
  try {
    restored.atomic(() => restored.connection.exec(exported.sql));
    expect(databaseManifest(restored)).toEqual(exported.manifest);
    expect(await loadSnapshot(restored)).toEqual(await loadSnapshot(env.DB));
    expect(restored.connection.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(restored.connection.prepare("SELECT name FROM d1_migrations ORDER BY name").all()).toEqual(
      env.DB.connection.prepare("SELECT name FROM schema_migrations ORDER BY name").all(),
    );
    expect(() => restored.connection.exec("UPDATE agent_inbox_receipts SET fingerprint='changed'")).toThrow(
      "Agent source ID conflict",
    );
    expect(() => restored.connection.exec("UPDATE transaction_history SET action='delete'")).toThrow(
      "cannot be edited",
    );
    expect(() => restored.atomic(() => restored.connection.exec(exported.sql))).toThrow("already exists");
    expect(databaseManifest(restored)).toEqual(exported.manifest);
  } finally {
    restored.close();
  }
});

it("refuses a source with migration drift", () => {
  env.DB.connection.exec("UPDATE schema_migrations SET checksum='wrong' WHERE name='0000_ledger.sql'");
  expect(() => cloudflareExport(env.DB)).toThrow("Source migrations do not match");
});

it("verifies child-first cloud dumps offline and reenables foreign key enforcement", () => {
  const db = new SqliteDatabase(":memory:");
  try {
    const result = restoreCloudflareSql(
      db,
      "CREATE TABLE child(id TEXT PRIMARY KEY,parent_id TEXT REFERENCES parent(id)); INSERT INTO child VALUES('child','parent'); CREATE TABLE parent(id TEXT PRIMARY KEY); INSERT INTO parent VALUES('parent');",
    );
    expect(result.map((table) => table.name)).toEqual(["child", "parent"]);
    expect(db.connection.prepare("PRAGMA foreign_keys").get()?.foreign_keys).toBe(1);
    expect(() => db.connection.exec("INSERT INTO child VALUES('bad','missing')")).toThrow();
    expect(() => restoreCloudflareSql(db, "SELECT 1")).toThrow("empty local database");
  } finally {
    db.close();
  }
});
