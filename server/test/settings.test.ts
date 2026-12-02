import { env } from "./runtime";
import { beforeEach, expect, it } from "vitest";
import app from "../index";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import { balancesAsOf, categoryReport, categoryTotals, netWorthAsOf } from "../../src/lib/ledger";
import type { Transaction } from "../../src/types";

const request = (path: string, body: unknown, method = "PUT") =>
  app.request(
    `http://ledger.local/api${path}`,
    { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    env,
  );
const draft = (tx: Transaction) => ({
  id: tx.id,
  date: tx.date,
  type: tx.type,
  description: tx.description,
  note: tx.note,
  accountId: tx.accountId,
  toAccountId: tx.toAccountId,
  lines: tx.lines,
});
const category = { id: "exp_food", name: "Food", kind: "expense", parentId: "exp_daily" };
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("persists account and person corrections without rewriting transactions", async () => {
  const before = await loadSnapshot(env.DB);
  const account = {
    ...fixture.accounts[0],
    name: "Savings",
    kind: "wallet",
    openingBalance: -12.34,
    openedOn: "2026-03-01",
    detail: "Personal account",
  };
  expect((await request(`/accounts/${account.id}`, account)).status).toBe(200);
  const person = { ...fixture.people[0], name: "Close friends", openingBalance: 45.67 };
  expect((await request(`/people/${person.id}`, person)).status).toBe(200);
  const after = await loadSnapshot(env.DB);
  expect(after.accounts[0]).toEqual(account);
  expect(after.people[0]).toEqual(person);
  expect(after.transactions).toEqual(before.transactions);
  expect(
    balancesAsOf(after.accounts, after.people, after.transactions, "2026-09-30").get(account.id),
  ).toBeCloseTo(-12.34 + 10000 - 10.01, 2);
});
it("rejects conflicting names, fractional paise, invalid dates, mismatched IDs and missing ledgers", async () => {
  const before = await loadSnapshot(env.DB);
  const account = fixture.accounts[0];
  for (const body of [
    { ...account, name: "friends" },
    { ...account, openingBalance: 0.001 },
    { ...account, openedOn: "2026-02-30" },
    { ...account, id: "acc_other" },
    { ...account, archived: true },
  ]) {
    expect((await request(`/accounts/${account.id}`, body)).status).toBe(body.name === "friends" ? 409 : 400);
  }
  expect((await request("/accounts/acc_missing", { ...account, id: "acc_missing" })).status).toBe(404);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("rejects opening dates after existing activity at the API and database boundaries", async () => {
  const before = await loadSnapshot(env.DB);
  expect(
    (
      await request("/accounts/acc_hdfc", {
        ...fixture.accounts[0],
        name: "Rejected rename",
        openedOn: "2026-09-26",
      })
    ).status,
  ).toBe(400);
  await expect(
    env.DB.batch([
      env.DB.prepare("UPDATE ledgers SET name = 'Rejected rename' WHERE id = 'acc_hdfc'"),
      env.DB.prepare("UPDATE ledgers SET opened_on = '2026-09-26' WHERE id = 'acc_hdfc'"),
    ]),
  ).rejects.toThrow();
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("rolls back new transactions before opening dates and permits entries on the opening date", async () => {
  const before = await loadSnapshot(env.DB);
  const tx = fixture.transactions.find((record) => record.type === "expense")!;
  expect(
    (await request("/transactions", { ...draft(tx), id: "tx_early", date: "2026-03-31" }, "POST")).status,
  ).toBe(400);
  await expect(
    env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (id,date,type,description,source,account_id) VALUES ('tx_early','2026-03-31','expense','Early','manual','acc_hdfc')",
      ),
      env.DB.prepare(
        "INSERT INTO journal_lines VALUES ('tx_early',0,'acc_hdfc',0,100),('tx_early',1,'exp_others',100,0)",
      ),
      env.DB.prepare("UPDATE transactions SET posted=1 WHERE id='tx_early'"),
    ]),
  ).rejects.toThrow();
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(
    (await request("/transactions", { ...draft(tx), id: "tx_opening", date: "2026-04-01" }, "POST")).status,
  ).toBe(201);
});
it("supports optional subcategories while preventing used categories from becoming parents", async () => {
  const before = await loadSnapshot(env.DB);
  expect((await request("/categories", category, "POST")).status).toBe(201);
  expect((await request("/categories", category, "POST")).status).toBe(201);
  const group = { id: "exp_group", name: "Travel", kind: "expense", parentId: null };
  expect((await request("/categories", group, "POST")).status).toBe(201);
  expect((await request(`/categories/${category.id}`, { ...category, parentId: group.id })).status).toBe(200);
  expect(
    (await request("/categories", { ...category, id: "exp_used_parent", parentId: "exp_others" }, "POST"))
      .status,
  ).toBe(400);
  expect(
    (
      await request(
        "/categories",
        { id: "inc_salary", name: "Salary", kind: "income", parentId: "inc_earnings" },
        "POST",
      )
    ).status,
  ).toBe(400);
  const after = await loadSnapshot(env.DB);
  expect(after.categories.find((c) => c.id === category.id)?.parentId).toBe(group.id);
  expect(after.transactions).toEqual(before.transactions);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  const invalid = {
    ...draft(original),
    id: "tx_parent",
    lines: original.lines.map((line) =>
      line.ledgerId === "exp_others" ? { ...line, ledgerId: "exp_daily" } : line,
    ),
  };
  expect((await request("/transactions", invalid, "POST")).status).toBe(400);
});
it("rejects category cycles, kind changes, missing parents and duplicate sibling names", async () => {
  expect((await request("/categories", category, "POST")).status).toBe(201);
  const before = await loadSnapshot(env.DB);
  expect(
    (await request("/categories/exp_daily", { ...fixture.categories[0], parentId: category.id })).status,
  ).toBe(400);
  expect((await request(`/categories/${category.id}`, { ...category, kind: "income" })).status).toBe(400);
  expect(
    (await request("/categories", { ...category, id: "exp_bad", parentId: "inc_earnings" }, "POST")).status,
  ).toBe(400);
  expect(
    (await request("/categories", { ...category, id: "exp_bad", parentId: "exp_missing" }, "POST")).status,
  ).toBe(400);
  expect(
    (await request("/categories", { ...category, id: "exp_duplicate", name: "food" }, "POST")).status,
  ).toBe(409);
  expect((await request("/categories", { ...category, name: "Changed same ID" }, "POST")).status).toBe(409);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("archives entire category branches atomically and restores parents before children", async () => {
  await request("/categories", category, "POST");
  const before = await loadSnapshot(env.DB);
  expect((await request("/ledgers/exp_daily/archive", { archived: true })).status).toBe(200);
  const archived = await loadSnapshot(env.DB);
  expect(archived.categories.filter((c) => c.kind === "expense").every((c) => c.archived)).toBe(true);
  expect(archived.transactions).toEqual(before.transactions);
  expect(
    categoryReport(
      archived.categories,
      "expense",
      categoryTotals(archived.transactions, "expense", new Set(["2026-09"])),
    ).total,
  ).toBe(240.01);
  expect((await request(`/ledgers/${category.id}/archive`, { archived: false })).status).toBe(400);
  expect((await request("/categories", { ...category, id: "exp_new" }, "POST")).status).toBe(400);
  expect((await request("/ledgers/exp_daily/archive", { archived: false })).status).toBe(200);
  expect((await loadSnapshot(env.DB)).categories.find((c) => c.id === "exp_others")?.archived).toBe(true);
  expect((await request("/ledgers/exp_others/archive", { archived: false })).status).toBe(200);
  expect((await request(`/ledgers/${category.id}/archive`, { archived: false })).status).toBe(200);
  expect((await loadSnapshot(env.DB)).categories.some((c) => c.archived)).toBe(false);
});
it("rolls back the entire branch if archiving one descendant fails", async () => {
  const before = await loadSnapshot(env.DB);
  await env.DB.exec(
    "CREATE TRIGGER reject_archive_test BEFORE UPDATE OF archived ON ledgers WHEN NEW.id = 'exp_others' AND NEW.archived=1 BEGIN SELECT RAISE(ABORT,'Test failure'); END;",
  );
  expect((await request("/ledgers/exp_daily/archive", { archived: true })).status).toBe(500);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("keeps archived balances and permits historical edits while rejecting new allocations", async () => {
  // Close HDFC without changing its existing entries.
  expect(
    (
      await request("/accounts/acc_hdfc", {
        ...fixture.accounts[0],
        openingBalance: -9989.99,
      })
    ).status,
  ).toBe(200);
  expect((await request("/people/per_alex", { ...fixture.people[1], openingBalance: 100 })).status).toBe(200);
  const before = await loadSnapshot(env.DB);
  for (const id of ["acc_hdfc", "per_alex", "exp_daily"])
    expect((await request(`/ledgers/${id}/archive`, { archived: true })).status).toBe(200);
  const archived = await loadSnapshot(env.DB);
  expect(netWorthAsOf(archived.accounts, archived.people, archived.transactions, "2026-09-30")).toEqual(
    netWorthAsOf(before.accounts, before.people, before.transactions, "2026-09-30"),
  );
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  expect((await request("/transactions", { ...draft(original), id: "tx_new_archived" }, "POST")).status).toBe(
    400,
  );
  expect(
    (
      await request(`/transactions/${original.id}`, {
        ...draft(original),
        description: "Historical correction",
      })
    ).status,
  ).toBe(200);
  const transfer = fixture.transactions.find((tx) => tx.type === "transfer")!;
  expect(
    (await request("/transactions", { ...draft(transfer), id: "tx_archived_person" }, "POST")).status,
  ).toBe(400);
  expect((await request("/ledgers/acc_hdfc/archive", { archived: false })).status).toBe(200);
  expect((await loadSnapshot(env.DB)).accounts[0].archived).toBeUndefined();
});

it("rejects positive and negative account balances down to one paise without changing history", async () => {
  const before = await loadSnapshot(env.DB);
  const response = await request("/ledgers/acc_hdfc/archive", { archived: true });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: "An account must have a zero balance before it can be archived.",
  });
  expect(await loadSnapshot(env.DB)).toEqual(before);
  for (const openingBalance of [0.01, -0.01]) {
    expect((await request("/accounts/acc_idfc", { ...fixture.accounts[2], openingBalance })).status).toBe(
      200,
    );
    const snapshot = await loadSnapshot(env.DB);
    expect((await request("/ledgers/acc_idfc/archive", { archived: true })).status).toBe(400);
    expect(await loadSnapshot(env.DB)).toEqual(snapshot);
  }
});
it("archives a settled account with split history and includes future entries in the balance check", async () => {
  const before = await loadSnapshot(env.DB);
  expect((await request("/ledgers/acc_kotak/archive", { archived: true })).status).toBe(200);
  const after = await loadSnapshot(env.DB);
  expect(after.accounts.find((account) => account.id === "acc_kotak")?.archived).toBe(true);
  expect(after.transactions).toEqual(before.transactions);
  expect((await request("/ledgers/acc_kotak/archive", { archived: false })).status).toBe(200);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  expect(
    (
      await request(
        "/transactions",
        {
          ...draft(original),
          id: "tx_future",
          date: "9999-12-31",
          accountId: "acc_kotak",
          lines: original.lines.map((line) =>
            line.ledgerId === "acc_hdfc" ? { ...line, ledgerId: "acc_kotak" } : line,
          ),
        },
        "POST",
      )
    ).status,
  ).toBe(201);
  const snapshot = await loadSnapshot(env.DB);
  expect((await request("/ledgers/acc_kotak/archive", { archived: true })).status).toBe(400);
  expect(await loadSnapshot(env.DB)).toEqual(snapshot);
});

it("only archives settled people, preserves their entries and permits historical edits and restoration", async () => {
  for (const id of ["per_friends", "per_alex"]) {
    const before = await loadSnapshot(env.DB);
    expect((await request(`/ledgers/${id}/archive`, { archived: true })).status).toBe(400);
    expect(await loadSnapshot(env.DB)).toEqual(before);
  }
  for (const openingBalance of [100.01, 99.99]) {
    expect((await request("/people/per_alex", { ...fixture.people[1], openingBalance })).status).toBe(200);
    expect((await request("/ledgers/per_alex/archive", { archived: true })).status).toBe(400);
  }
  expect((await request("/people/per_alex", { ...fixture.people[1], openingBalance: 100 })).status).toBe(200);
  const before = await loadSnapshot(env.DB);
  expect((await request("/ledgers/per_alex/archive", { archived: true })).status).toBe(200);
  const after = await loadSnapshot(env.DB);
  expect(after.people[1].archived).toBe(true);
  expect(after.transactions).toEqual(before.transactions);
  const original = fixture.transactions.find((tx) => tx.type === "transfer")!;
  expect(
    (
      await request(`/transactions/${original.id}`, {
        ...draft(original),
        description: "Historical correction",
      })
    ).status,
  ).toBe(200);
  expect(
    (await request("/transactions", { ...draft(original), id: "tx_archived_new_person" }, "POST")).status,
  ).toBe(400);
  expect((await request("/ledgers/per_alex/archive", { archived: false })).status).toBe(200);
  expect((await loadSnapshot(env.DB)).people[1].archived).toBeUndefined();
});

it("deletes unused accounts, people and categories without changing transactions", async () => {
  const before = await loadSnapshot(env.DB);
  const account = {
    id: "acc_unused",
    name: "Unused account",
    kind: "cash",
    openingBalance: 0,
    openedOn: "2026-04-01",
  };
  const person = { id: "per_unused", name: "Unused person", openingBalance: 0, openedOn: "2026-04-01" };
  const unusedCategory = { id: "exp_unused", name: "Unused category", kind: "expense", parentId: null };
  for (const [path, record] of [
    ["accounts", account],
    ["people", person],
    ["categories", unusedCategory],
  ] as const) {
    expect((await request(`/${path}`, record, "POST")).status).toBe(201);
    const response = await request(`/ledgers/${record.id}`, undefined, "DELETE");
    expect(response.status).toBe(200);
    const catalog = (await response.json()) as {
      accounts: { id: string }[];
      people: { id: string }[];
      categories: { id: string }[];
    };
    expect(
      [...catalog.accounts, ...catalog.people, ...catalog.categories].some((item) => item.id === record.id),
    ).toBe(false);
  }
  expect(await loadSnapshot(env.DB)).toEqual(before);
});

it("rejects deletion of used ledgers and parents, preserving history", async () => {
  const before = await loadSnapshot(env.DB);
  for (const id of [
    "acc_hdfc",
    "acc_kotak",
    "per_alex",
    "per_friends",
    "exp_others",
    "inc_earnings",
    "exp_daily",
  ]) {
    expect((await request(`/ledgers/${id}`, undefined, "DELETE")).status).toBe(409);
  }
  expect((await request("/ledgers/acc_missing", undefined, "DELETE")).status).toBe(404);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});

it("returns 409 instead of 500 when deleting an account referenced by pending inbox entries", async () => {
  const account = {
    id: "acc_inbox_used",
    name: "Pending inbox account",
    kind: "bank",
    openingBalance: 0,
    openedOn: "2026-04-01",
  };
  expect((await request("/accounts", account, "POST")).status).toBe(201);
  await env.DB.prepare(
    `INSERT INTO inbox_entries (id,date,amount_paise,account_id,direction,narration_hint,received_at)
     VALUES ('inb_block_del','2026-09-20',1000,'acc_inbox_used','debit','Pending alert','2026-09-20T00:00:00.000Z')`,
  ).run();

  const response = await request("/ledgers/acc_inbox_used", undefined, "DELETE");
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "Only ledgers with no entries, pending Inbox alerts, or child categories can be deleted.",
  });
  expect((await loadSnapshot(env.DB)).accounts.some((item) => item.id === "acc_inbox_used")).toBe(true);
});
