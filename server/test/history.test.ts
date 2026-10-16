import { beforeEach, expect, it } from "vitest";
import app from "../index";
import { env } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import type { Transaction } from "../../src/types";
import { historyPageSchema, transactionVersion } from "../../shared/history";
import { deleteTransaction, saveTransaction } from "../api/ledger";
import { listTransactionHistory, undoTransactionHistory } from "../api/history";
import { exportBackup, previewRestore, restoreBackup } from "../api/backup";

const expense = fixture.transactions.find((tx) => tx.type === "expense")!;
const draft = (tx: Transaction) => {
  const { id, date, type, description, note, accountId, toAccountId, lines } = tx;
  return { id, date, type, description, note, accountId, toAccountId, lines };
};
const current = async (id: string) => (await loadSnapshot(env.DB, id)).transactions[0];
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("records complete before/after values atomically, with stable names and timestamps", async () => {
  expect((await listTransactionHistory(env.DB)).entries).toEqual([]);
  const created = await saveTransaction(
    env.DB,
    draft({ ...expense, id: "tx_history", description: "Added" }),
    "create",
  );
  await saveTransaction(
    env.DB,
    draft({ ...created.transaction, description: "Edited", note: "Details" }),
    "update",
  );
  await deleteTransaction(env.DB, "tx_history");
  await deleteTransaction(env.DB, "tx_history");
  const page = historyPageSchema.parse(await listTransactionHistory(env.DB));
  expect(page.entries.map((entry) => entry.action)).toEqual(["delete", "update", "create"]);
  expect(page.entries[0]).toMatchObject({
    before: { description: "Edited", note: "Details" },
    after: null,
    canUndo: true,
  });
  expect(page.entries[1]).toMatchObject({
    before: { description: "Added" },
    after: { description: "Edited" },
    canUndo: false,
  });
  expect(page.entries[2]).toMatchObject({ before: null, after: { description: "Added" } });
  expect(page.entries[0].ledgerNames).toMatchObject({ acc_hdfc: "HDFC", exp_others: "Others" });
  await env.DB.prepare("UPDATE ledgers SET name='Renamed' WHERE id='exp_others'").run();
  expect((await listTransactionHistory(env.DB)).entries[0].ledgerNames.exp_others).toBe("Others");
});

it.each(fixture.transactions)(
  "undoes an edit to a $type transaction and records the inverse",
  async (original) => {
    await saveTransaction(
      env.DB,
      draft({
        ...original,
        description: "Changed",
        lines: original.lines.map((line) => ({ ...line, debit: line.debit * 2, credit: line.credit * 2 })),
      }),
      "update",
    );
    const entry = (await listTransactionHistory(env.DB)).entries[0];
    await undoTransactionHistory(env.DB, entry.id);
    expect(transactionVersion(await current(original.id))).toBe(transactionVersion(original));
    const log = (await listTransactionHistory(env.DB)).entries;
    expect(log[0]).toMatchObject({
      action: "undo",
      undoOf: entry.id,
      before: { description: "Changed" },
      after: { description: original.description },
    });
    expect(log[1]).toMatchObject({ canUndo: false, undoReason: "Already undone." });
    await undoTransactionHistory(env.DB, log[0].id);
    expect((await current(original.id)).description).toBe("Changed");
  },
);

it("restores a deleted imported transaction, preserving ID, source, text, allocations and balances", async () => {
  const before = await loadSnapshot(env.DB);
  await deleteTransaction(env.DB, expense.id);
  const entry = (await listTransactionHistory(env.DB)).entries[0];
  await undoTransactionHistory(env.DB, entry.id);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect((await current(expense.id)).source).toBe("import");
});

it("undoes an addition and safely retries without replaying over later changes", async () => {
  const tx = { ...expense, id: "tx_addition" };
  await saveTransaction(env.DB, draft(tx), "create");
  // Repeated creates and unchanged updates do not fabricate history.
  await saveTransaction(env.DB, draft(tx), "create");
  await saveTransaction(env.DB, draft(tx), "update");
  const entry = (await listTransactionHistory(env.DB)).entries[0];
  expect((await listTransactionHistory(env.DB)).entries).toHaveLength(1);
  await undoTransactionHistory(env.DB, entry.id);
  expect(await current(tx.id)).toBeUndefined();
  await saveTransaction(env.DB, draft({ ...tx, description: "Later new transaction" }), "create");
  await undoTransactionHistory(env.DB, entry.id);
  expect((await current(tx.id)).description).toBe("Later new transaction");
  expect((await listTransactionHistory(env.DB)).entries).toHaveLength(3);
});

it("refuses an older undo after a newer edit or a full ledger restore", async () => {
  await saveTransaction(env.DB, draft({ ...expense, description: "First" }), "update");
  const first = (await listTransactionHistory(env.DB)).entries[0];
  await saveTransaction(env.DB, draft({ ...expense, description: "Second" }), "update");
  await expect(undoTransactionHistory(env.DB, first.id)).rejects.toMatchObject({ status: 409 });
  const latest = (await listTransactionHistory(env.DB)).entries[0];
  const backup = await exportBackup(env.DB);
  const preview = await previewRestore(env.DB, backup);
  await restoreBackup(env.DB, {
    backup,
    confirm: "REPLACE",
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
  });
  await expect(undoTransactionHistory(env.DB, latest.id)).rejects.toMatchObject({ status: 409 });
  expect((await listTransactionHistory(env.DB)).entries[0].undoReason).toBe("Before a ledger restore.");
  expect((await current(expense.id)).description).toBe("Second");
});

it("does not resurrect missing ledgers and can restore historical entries into archived ledgers", async () => {
  await deleteTransaction(env.DB, expense.id);
  const entry = (await listTransactionHistory(env.DB)).entries[0];
  await env.DB.prepare("UPDATE ledgers SET archived=1 WHERE id='acc_hdfc'").run();
  await undoTransactionHistory(env.DB, entry.id);
  expect(transactionVersion(await current(expense.id))).toBe(transactionVersion(expense));
  await deleteTransaction(env.DB, expense.id);
  const next = (await listTransactionHistory(env.DB)).entries[0];
  await env.DB.prepare("DELETE FROM ledgers WHERE id='acc_hdfc'")
    .run()
    .catch(async () => {
      // Earnings references the same account; remove it first.
      await deleteTransaction(env.DB, "tx_income");
      await env.DB.prepare("DELETE FROM ledgers WHERE id='acc_hdfc'").run();
    });
  await expect(undoTransactionHistory(env.DB, next.id)).rejects.toMatchObject({ status: 400 });
  expect(await current(expense.id)).toBeUndefined();
});

it("rolls back financial changes when audit insertion fails and keeps history append-only", async () => {
  await saveTransaction(env.DB, draft({ ...expense, description: "Logged" }), "update");
  const before = await loadSnapshot(env.DB);
  await env.DB.exec(
    "CREATE TRIGGER reject_history BEFORE INSERT ON transaction_history BEGIN SELECT RAISE(ABORT,'Rejected'); END;",
  );
  await expect(deleteTransaction(env.DB, expense.id)).rejects.toThrow();
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect((await listTransactionHistory(env.DB)).entries).toHaveLength(1);
  await expect(env.DB.prepare("DELETE FROM transaction_history").run()).rejects.toThrow();
  await expect(env.DB.prepare("UPDATE transaction_history SET action='delete'").run()).rejects.toThrow();
});

it("protects the before snapshot and financial mutation against concurrent writes", async () => {
  const results = await Promise.allSettled([
    saveTransaction(env.DB, draft({ ...expense, description: "One" }), "update"),
    saveTransaction(env.DB, draft({ ...expense, description: "Two" }), "update"),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const log = (await listTransactionHistory(env.DB)).entries;
  expect(log).toHaveLength(1);
  expect(log[0].before?.description).toBe(expense.description);
  expect(log[0].after?.description).toBe((await current(expense.id)).description);
});

it("paginates history without gaps and exposes validated same-origin API routes", async () => {
  for (let i = 0; i < 33; i++)
    await saveTransaction(env.DB, draft({ ...expense, description: `Edit ${i}` }), "update");
  const response = await app.request("http://ledger.local/api/transaction-history", {}, env);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const page = historyPageSchema.parse(await response.json());
  expect(page.entries).toHaveLength(30);
  const older = await listTransactionHistory(env.DB, page.nextCursor!);
  expect(older.entries).toHaveLength(3);
  expect(older.nextCursor).toBeNull();
  expect(new Set([...page.entries, ...older.entries].map((entry) => entry.id)).size).toBe(33);
  const path = `http://ledger.local/api/transaction-history/${page.entries[0].id}/undo`;
  expect(
    (
      await app.request(
        path,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: "http://evil.test" },
          body: "{}",
        },
        env,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await app.request(
        path,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
        env,
      )
    ).status,
  ).toBe(200);
  expect(
    (await app.request("http://ledger.local/api/transaction-history?cursor=invalid", {}, env)).status,
  ).toBe(400);
});

it("logs Inbox approvals once and undo removes only the posted transaction", async () => {
  const inboxId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO inbox_entries (id,date,amount_paise,account_id,direction,narration_hint,received_at) VALUES (?,?,?,?,?,?,?)",
  )
    .bind(inboxId, expense.date, 1001, expense.accountId, "debit", "Hint", new Date().toISOString())
    .run();
  const input = draft({ ...expense, id: `tx_${inboxId}` });
  await saveTransaction(env.DB, input, "create", inboxId);
  await saveTransaction(env.DB, input, "create", inboxId);
  const log = (await listTransactionHistory(env.DB)).entries;
  expect(log).toHaveLength(1);
  expect(log[0].after?.source).toBe("import");
  await undoTransactionHistory(env.DB, log[0].id);
  expect(await current(input.id)).toBeUndefined();
  expect(await env.DB.prepare("SELECT COUNT(*) AS count FROM inbox_entries").first("count")).toBe(0);
});
