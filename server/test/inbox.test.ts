import { env } from "./runtime";
import { beforeEach, expect, it } from "vitest";
import { ingestInbox } from "../api/inbox";
import { ApiError } from "../api/errors";
import app from "../index";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import { makeTx } from "../../src/state/store-model";
import type { InboxItem } from "../../shared/inbox";
import type { Transaction } from "../../src/types";
import { exportBackup, previewRestore, restoreBackup } from "../api/backup";

const entry = {
  date: "2026-10-03",
  amount: 1250.5,
  account: "HDFC",
  direction: "debit",
  narration: "Temporary source hint",
};
function request(path: string, method = "GET", body?: unknown, token = "synthetic-inbox-test-token") {
  return app.request(
    `http://ledger.local/api${path}`,
    {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  );
}
const ingest = async (entries: unknown[] = [entry]) => {
  try {
    return Response.json(await ingestInbox(env.DB, { version: 1, entries }), { status: 201 });
  } catch (error) {
    return Response.json({}, { status: error instanceof ApiError ? error.status : 500 });
  }
};
const pending = async () => (await (await request("/inbox")).json()) as InboxItem[];
const draft = (tx: Transaction) => ({
  id: tx.id,
  date: tx.date,
  type: tx.type,
  description: tx.description,
  accountId: tx.accountId,
  toAccountId: tx.toAccountId,
  lines: tx.lines,
});
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("retires the push endpoint", async () => {
  expect((await request("/inbox/ingest", "POST", {})).status).toBe(404);
});
it("imports pending entries without changing the ledger and skips a repeated snapshot", async () => {
  const before = await loadSnapshot(env.DB);
  expect(await ingestInbox(env.DB, { version: 1, entries: [entry] }, "snapshot")).toEqual({
    imported: 1,
    alreadyImported: false,
  });
  expect(await ingestInbox(env.DB, { version: 1, entries: [entry] }, "snapshot")).toEqual({
    imported: 0,
    alreadyImported: true,
  });
  expect(await pending()).toHaveLength(1);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  await request(`/inbox/${(await pending())[0].id}`, "DELETE");
  expect(await ingestInbox(env.DB, { version: 1, entries: [entry] }, "snapshot")).toEqual({
    imported: 0,
    alreadyImported: true,
  });
  expect(await pending()).toHaveLength(0);
});
it("rejects a whole submission for any invalid row or unknown/archived account", async () => {
  for (const invalid of [
    { ...entry, account: "hdfc" },
    { ...entry, amount: 1.001 },
    { ...entry, amount: 0 },
    { ...entry, date: "03-10-2026" },
    { ...entry, date: "2026-02-30" },
    { ...entry, date: "9999-12-31" },
    { ...entry, date: "2026-03-31" },
    { ...entry, direction: "out" },
    { ...entry, narration: "x".repeat(501) },
    { ...entry, extra: 1 },
  ]) {
    expect((await ingest([entry, invalid])).status).toBe(400);
    expect(await pending()).toHaveLength(0);
  }
  await env.DB.prepare("UPDATE ledgers SET archived = 1 WHERE id = 'acc_hdfc'").run();
  expect((await ingest()).status).toBe(400);
});
it("rolls back every row when the database refuses an ingestion insert", async () => {
  await env.DB.exec(
    "CREATE TRIGGER reject_inbox_test BEFORE INSERT ON inbox_entries WHEN NEW.narration_hint = 'Reject row' BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;",
  );
  expect((await ingest([entry, { ...entry, narration: "Reject row" }])).status).toBe(500);
  expect(await pending()).toHaveLength(0);
});
it.each(["expense", "income", "transfer", "split"] as const)(
  "approves editable %s entries atomically, saves only user narration, and supports an uncertain approval retry",
  async (type) => {
    await ingest([{ ...entry, direction: type === "income" ? "credit" : "debit" }]);
    const item = (await pending())[0];
    const common = { date: "2026-10-02", description: "My own narration", source: "import" as const };
    const tx = makeTx(
      type === "split"
        ? {
            ...common,
            type,
            lines: [
              { ledgerId: "acc_kotak", credit: 400, debit: 0 },
              { ledgerId: "exp_others", debit: 100, credit: 0 },
              { ledgerId: "per_friends", debit: 300, credit: 0 },
            ],
          }
        : {
            ...common,
            type,
            amount: 400,
            accountId: "acc_kotak",
            toAccountId: type === "transfer" ? "per_friends" : undefined,
            categoryId: type === "expense" ? "exp_others" : type === "income" ? "inc_earnings" : undefined,
          },
      `tx_${item.id}`,
    );
    const response = await request(`/inbox/${item.id}/approve`, "POST", draft(tx));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      source: "import",
      description: "My own narration",
      date: "2026-10-02",
      amount: 400,
    });
    expect(await pending()).toHaveLength(0);
    const after = await loadSnapshot(env.DB);
    expect(after.transactions).toHaveLength(fixture.transactions.length + 1);
    expect(JSON.stringify(after)).not.toContain(entry.narration);
    expect((await request(`/inbox/${item.id}/approve`, "POST", draft(tx))).status).toBe(201);
    expect((await loadSnapshot(env.DB)).transactions).toHaveLength(after.transactions.length);
  },
);
it("failed approval retains the pending hint and leaves the ledger unchanged", async () => {
  await ingest();
  const item = (await pending())[0];
  const before = await loadSnapshot(env.DB);
  const tx = makeTx(
    {
      type: "expense",
      date: item.date,
      amount: item.amount,
      accountId: item.accountId,
      categoryId: "exp_others",
      description: "Force failure",
    },
    `tx_${item.id}`,
  );
  for (const invalid of [
    { ...draft(tx), date: "9999-12-31" },
    { ...draft(tx), id: "tx_wrong" },
  ])
    expect((await request(`/inbox/${item.id}/approve`, "POST", invalid)).status).toBe(400);
  await env.DB.exec(
    "CREATE TRIGGER reject_inbox_approval BEFORE UPDATE OF posted ON transactions WHEN NEW.posted = 1 AND NEW.description = 'Force failure' BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;",
  );
  expect((await request(`/inbox/${item.id}/approve`, "POST", draft(tx))).status).toBe(500);
  expect(await pending()).toEqual([item]);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("discard never creates a transaction and a discarded item cannot be approved", async () => {
  await ingest();
  const item = (await pending())[0];
  const before = await loadSnapshot(env.DB);
  expect((await request(`/inbox/${item.id}`, "DELETE")).status).toBe(204);
  expect(await pending()).toHaveLength(0);
  const tx = makeTx(
    {
      type: "expense",
      date: item.date,
      amount: item.amount,
      accountId: item.accountId,
      categoryId: "exp_others",
      description: "Own text",
    },
    `tx_${item.id}`,
  );
  expect((await request(`/inbox/${item.id}/approve`, "POST", draft(tx))).status).toBe(404);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("ledger restore clears pending Inbox while backups exclude its temporary hints", async () => {
  await ingest();
  const backup = await exportBackup(env.DB);
  expect(JSON.stringify(backup)).not.toContain(entry.narration);
  const preview = await previewRestore(env.DB, backup);
  await restoreBackup(env.DB, {
    backup,
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
    confirm: "REPLACE",
  });
  expect(await pending()).toHaveLength(0);
});

it("approves a person-paid expense with an empty description and excludes the source hint", async () => {
  await ingest();
  const item = (await pending())[0];
  const tx = makeTx(
    {
      type: "expense",
      date: item.date,
      amount: 100,
      accountId: "per_friends",
      categoryId: "exp_others",
      description: "",
    },
    `tx_${item.id}`,
  );
  const response = await request(`/inbox/${item.id}/approve`, "POST", draft(tx));
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ accountId: "per_friends", description: "" });
  const after = await loadSnapshot(env.DB);
  expect(JSON.stringify(after)).not.toContain(entry.narration);
  const backup = await exportBackup(env.DB);
  expect(backup.data.transactions.find((t) => t.id === tx.id)?.description).toBe("");
  expect((await previewRestore(env.DB, backup)).revision).toBeDefined();
});
it("clears all pending entries and receipts atomically, allowing the same sheet to import again", async () => {
  const before = await loadSnapshot(env.DB);
  await ingestInbox(
    env.DB,
    { version: 1, entries: [entry, { ...entry, narration: "Second entry" }] },
    "same-sheet",
  );
  expect((await request("/inbox", "DELETE")).status).toBe(204);
  expect(await pending()).toEqual([]);
  expect((await env.DB.prepare("SELECT * FROM inbox_sheet_receipts").all()).results).toEqual([]);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(await ingestInbox(env.DB, { version: 1, entries: [entry] }, "same-sheet")).toEqual({
    imported: 1,
    alreadyImported: false,
  });
  await request(`/inbox/${(await pending())[0].id}`, "DELETE");
  // Even an empty Inbox can reset import history.
  expect((await request("/inbox", "DELETE")).status).toBe(204);
  expect(await ingestInbox(env.DB, { version: 1, entries: [entry] }, "same-sheet")).toMatchObject({
    imported: 1,
  });
});
it("keeps pending entries and sync history intact if clearing fails", async () => {
  await ingestInbox(env.DB, { version: 1, entries: [entry] }, "same-sheet");
  const before = await pending();
  await env.DB.exec(
    "CREATE TRIGGER reject_receipt_clear BEFORE DELETE ON inbox_sheet_receipts BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;",
  );
  expect((await request("/inbox", "DELETE")).status).toBe(500);
  expect(await pending()).toEqual(before);
  expect(await ingestInbox(env.DB, { version: 1, entries: [entry] }, "same-sheet")).toMatchObject({
    alreadyImported: true,
  });
});
