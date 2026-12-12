import { env } from "./runtime";
import { SELF } from "./runtime";
import { beforeEach, expect, it } from "vitest";
import app from "../index";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot, loadTransactionContext } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import type { Transaction } from "../../src/types";
import { BASE_VERSION_HEADER, transactionVersionTag } from "../../shared/history";

const draft = (tx: Transaction) => ({
  id: tx.id,
  date: tx.date,
  type: tx.type,
  description: tx.description,
  accountId: tx.accountId,
  toAccountId: tx.toAccountId,
  note: tx.note,
  lines: tx.lines,
});
function request(path: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
  return app.request(
    `http://ledger.local/api${path}`,
    {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } }),
    },
    env,
  );
}
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});
it("loads the persisted snapshot and prevents caching", async () => {
  const response = await request("/snapshot");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual(await loadSnapshot(env.DB));
  expect((await request("/missing")).status).toBe(404);
});
it.each(fixture.transactions)(
  "creates and reloads a $type entry, with safe repeated creates",
  async (original) => {
    const body = draft({ ...original, id: `tx_new_${original.type}`, description: "New entry" });
    const response = await request("/transactions", "POST", body);
    expect(response.status).toBe(201);
    const saved: Transaction = await response.json();
    expect(saved.source).toBe("manual");
    expect((await loadSnapshot(env.DB)).transactions.find((tx) => tx.id === body.id)).toEqual(saved);
    expect((await request("/transactions", "POST", body)).status).toBe(200);
    expect((await request("/transactions", "POST", { ...body, description: "Different" })).status).toBe(409);
    expect((await loadSnapshot(env.DB)).transactions).toHaveLength(5);
  },
);
it("tags every snapshot transaction exactly as the server's edit path does", async () => {
  const snapshot = await loadSnapshot(env.DB);
  expect(snapshot.transactions.length).toBeGreaterThan(0);
  for (const tx of snapshot.transactions) {
    const { snapshot: context } = await loadTransactionContext(env.DB, tx.id);
    expect(transactionVersionTag(context.transactions[0]), tx.id).toBe(transactionVersionTag(tx));
    // An unchanged save from a fresh copy is never a conflict, whatever the transaction type.
    const response = await request(`/transactions/${tx.id}`, "PUT", draft(tx), {
      [BASE_VERSION_HEADER]: transactionVersionTag(tx),
    });
    expect(response.status, tx.id).toBe(200);
  }
});
it("rejects an edit that started from a stale copy instead of overwriting the newer change", async () => {
  const current = (await loadSnapshot(env.DB)).transactions.find((tx) => tx.type === "expense")!;
  const baseVersion = transactionVersionTag(current);
  const fromTab = (description: string, version: string) =>
    request(
      `/transactions/${current.id}`,
      "PUT",
      { ...draft(current), description },
      {
        [BASE_VERSION_HEADER]: version,
      },
    );
  const first = await fromTab("Edited in tab A", baseVersion);
  expect(first.status).toBe(200);
  const stale = await fromTab("Edited in tab B", baseVersion);
  expect(stale.status).toBe(409);
  expect((await stale.json()).error).toMatch(/changed elsewhere/);
  const saved = (await loadSnapshot(env.DB)).transactions.find((tx) => tx.id === current.id)!;
  expect(saved.description).toBe("Edited in tab A");
  // The browser keeps the PUT response as its copy, so it must tag identically to a reload.
  expect(transactionVersionTag(await first.clone().json())).toBe(transactionVersionTag(saved));
  // Re-sending the already-saved values is an idempotent retry, not a conflict.
  expect((await fromTab("Edited in tab A", baseVersion)).status).toBe(200);
  expect((await fromTab("Edited again", transactionVersionTag(saved))).status).toBe(200);
});
it("edits a split atomically, preserves its imported source, and deletes its lines", async () => {
  const original = fixture.transactions.find((tx) => tx.type === "split")!;
  const body = {
    ...draft(original),
    description: "Changed",
    note: "A note",
    lines: original.lines.map((line) => ({ ...line, debit: line.debit * 2, credit: line.credit * 2 })),
  };
  const response = await request(`/transactions/${original.id}`, "PUT", body);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    amount: 2000,
    source: "import",
    description: "Changed",
    note: "A note",
  });
  const reloaded = await request("/snapshot");
  expect(await reloaded.json()).toEqual(await loadSnapshot(env.DB));
  expect((await request(`/transactions/${original.id}`, "DELETE")).status).toBe(204);
  expect((await request(`/transactions/${original.id}`, "DELETE")).status).toBe(204);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM journal_lines WHERE transaction_id = ?")
      .bind(original.id)
      .first("count"),
  ).toBe(0);
  expect((await request(`/transactions/${original.id}`, "PUT", body)).status).toBe(404);
});
it("allows the same person or account on both sides of a split transaction", async () => {
  const response = await request("/transactions", "POST", {
    id: "tx_bidirectional_split",
    date: "2026-10-03",
    type: "split",
    description: "Scene Movie",
    accountId: "acc_kotak",
    lines: [
      { ledgerId: "acc_kotak", debit: 0, credit: 183.8 },
      { ledgerId: "per_alex", debit: 0, credit: 290 },
      { ledgerId: "exp_others", debit: 157.94, credit: 0 },
      { ledgerId: "per_alex", debit: 157.93, credit: 0 },
      { ledgerId: "per_friends", debit: 157.93, credit: 0 },
    ],
  });
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    id: "tx_bidirectional_split",
    type: "split",
    amount: 473.8,
  });
  const reloaded = await request("/snapshot");
  expect(await reloaded.json()).toEqual(await loadSnapshot(env.DB));
});
it("rolls back an edit if the database refuses its final posting", async () => {
  const before = await loadSnapshot(env.DB);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  await env.DB.exec(
    "CREATE TRIGGER reject_test_post BEFORE UPDATE OF posted ON transactions WHEN NEW.posted = 1 AND NEW.description = 'Force rollback' BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;",
  );
  expect(
    (
      await request(`/transactions/${original.id}`, "PUT", {
        ...draft(original),
        description: "Force rollback",
      })
    ).status,
  ).toBe(500);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM transactions WHERE posted = 0").first("count"),
  ).toBe(0);
});
it("rejects invalid dates, fractional paise, references, allocations, source spoofing, and mismatched IDs", async () => {
  const before = await loadSnapshot(env.DB);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  const body = draft({ ...original, id: "tx_invalid" });
  for (const invalid of [
    { ...body, date: "2026-02-30" },
    { ...body, source: "import" },
    { ...body, lines: body.lines.map((line) => ({ ...line, debit: line.debit ? 1.001 : 0 })) },
    { ...body, lines: body.lines.map((line) => ({ ...line, credit: line.credit ? 1 : 0 })) },
    { ...body, accountId: "acc_missing" },
    { ...body, lines: [body.lines[0], body.lines[0]] },
    { ...body, type: "split" },
  ])
    expect((await request("/transactions", "POST", invalid)).status).toBe(400);
  expect((await request(`/transactions/${original.id}`, "PUT", body)).status).toBe(400);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("rejects cross-origin writes, malformed JSON, non-JSON bodies, and oversized requests", async () => {
  const body = draft({ ...fixture.transactions[0], id: "tx_cross_origin" });
  expect((await request("/transactions", "POST", body, { Origin: "https://other.test" })).status).toBe(403);
  expect((await request("/transactions", "POST", body, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
  expect(
    (await app.request("http://ledger.local/api/transactions", { method: "POST", body: "{}" }, env)).status,
  ).toBe(415);
  expect(
    (
      await app.request(
        "http://ledger.local/api/transactions",
        { method: "POST", body: "{", headers: { "Content-Type": "application/json" } },
        env,
      )
    ).status,
  ).toBe(400);
  expect((await request("/transactions", "POST", { ...body, note: "x".repeat(70_000) })).status).toBe(413);
  expect((await loadSnapshot(env.DB)).transactions).toHaveLength(4);
});
it("persists new accounts and people and rejects existing names", async () => {
  const account = {
    id: "acc_new",
    name: "New bank",
    kind: "bank",
    openingBalance: 12.34,
    openedOn: "2026-10-03",
  };
  const person = { id: "per_new", name: "New friend", openingBalance: 0, openedOn: "2026-10-03" };
  expect((await request("/accounts", "POST", account)).status).toBe(201);
  expect((await request("/people", "POST", person)).status).toBe(201);
  expect(
    (await request("/accounts", "POST", { ...account, id: "acc_duplicate", name: "new friend" })).status,
  ).toBe(409);
  const snapshot = await loadSnapshot(env.DB);
  expect(snapshot.accounts.at(-1)).toEqual(account);
  expect(snapshot.people.at(-1)).toEqual(person);
  expect((await request("/accounts", "POST", account)).status).toBe(201);
});
it("keeps archived ledgers in history but excludes them from new allocations", async () => {
  await env.DB.prepare("UPDATE ledgers SET archived = 1 WHERE id = 'acc_hdfc'").run();
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  expect((await request("/transactions", "POST", draft({ ...original, id: "tx_archived" }))).status).toBe(
    400,
  );
  expect(
    (
      await request(`/transactions/${original.id}`, "PUT", {
        ...draft(original),
        description: "Historical correction",
      })
    ).status,
  ).toBe(200);
  expect((await loadSnapshot(env.DB)).accounts[0].archived).toBe(true);
});

it("routes API requests through the server entry point instead of the SPA fallback", async () => {
  const response = await SELF.fetch("http://ledger.local/api/snapshot");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(await loadSnapshot(env.DB));
  const missing = await SELF.fetch("http://ledger.local/api/does-not-exist");
  expect(missing.status).toBe(404);
  expect(missing.headers.get("Content-Type")).toContain("application/json");
});
