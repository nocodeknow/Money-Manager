import { beforeEach, expect, it, vi } from "vitest";
import app from "../index";
import { env } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";
import { listCheckpoints, protectCheckpoint } from "../api/checkpoints";
import { createBackup } from "../../shared/backup";
import type { Transaction } from "../../src/types";
import { saveTransaction } from "../api/ledger";

const draft = (tx: Transaction) => {
  const { id, date, type, description, note, accountId, toAccountId, lines } = tx;
  return { id, date, type, description, note, accountId, toAccountId, lines };
};
async function request(path: string, method = "GET", body?: unknown, token?: string) {
  return app.request(
    `http://ledger.local/api${path}`,
    {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { "X-Checkpoint-Confirmation": token } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  );
}
async function mark(date: string, id = crypto.randomUUID()) {
  const page = await listCheckpoints(env.DB);
  const response = await request("/checkpoints", "POST", { id, date, expectedRevision: page.revision });
  expect(response.status, await response.clone().text()).toBe(201);
  return response.json();
}
async function activeDate() {
  return (await listCheckpoints(env.DB)).checkpoints.find((c) => !c.invalidatedAt)?.date ?? null;
}
const expense = draft({
  ...fixture.transactions.find((t) => t.type === "expense")!,
  id: "tx_october",
  date: "2026-10-15",
});
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  expect((await request("/transactions", "POST", expense)).status).toBe(201);
});
async function checkpoints() {
  await mark("2026-09-30");
  await mark("2026-10-10");
  await mark("2026-10-20");
}

it("rejects a save if a checkpoint is created after its combined preflight read", async () => {
  const before = await loadSnapshot(env.DB);
  const batch = env.DB.batch.bind(env.DB);
  let inserted = false;
  const spy = vi.spyOn(env.DB, "batch").mockImplementation(async (statements) => {
    const result = await batch(statements);
    if (!inserted) {
      inserted = true;
      await env.DB.prepare("INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES(?,?,?)")
        .bind(crypto.randomUUID(), "2026-10-20", new Date().toISOString())
        .run();
    }
    return result;
  });
  try {
    await expect(
      saveTransaction(env.DB, { ...expense, id: "tx_racing_checkpoint" }, "create"),
    ).rejects.toMatchObject({ status: 409 });
  } finally {
    spy.mockRestore();
  }
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(await activeDate()).toBe("2026-10-20");
  expect(
    await env.DB.prepare(
      "SELECT id FROM transaction_history WHERE transaction_id='tx_racing_checkpoint'",
    ).first(),
  ).toBeNull();
});

it("starts without a checkpoint and persists ordered checkpoint history with safe create retries", async () => {
  expect(await activeDate()).toBeNull();
  const id = crypto.randomUUID();
  const page = await mark("2026-09-30", id);
  const retry = await request("/checkpoints", "POST", {
    id,
    date: "2026-09-30",
    expectedRevision: page.revision - 1,
  });
  expect(retry.status).toBe(201);
  expect((await listCheckpoints(env.DB)).checkpoints).toHaveLength(1);
  await mark("2026-10-10");
  expect(await activeDate()).toBe("2026-10-10");
});
it.each(["2026-10-15", "2026-10-10", "2026-09-30"])(
  "warns before changing %s and rolls back strictly before the affected date",
  async (date) => {
    // Move before reconciling so this test isolates the edited date.
    const original = { ...expense, date };
    expect((await request(`/transactions/${expense.id}`, "PUT", original)).status).toBe(200);
    await checkpoints();
    const before = await loadSnapshot(env.DB);
    const body = { ...original, description: "Edited reconciled entry" };
    const response = await request(`/transactions/${expense.id}`, "PUT", body);
    expect(response.status).toBe(409);
    const warning = (await response.json()).checkpointWarning;
    const expected = date === "2026-10-15" ? "2026-10-10" : date === "2026-10-10" ? "2026-09-30" : null;
    expect(warning.rollbackDate).toBe(expected);
    expect(await loadSnapshot(env.DB)).toEqual(before);
    expect(await activeDate()).toBe("2026-10-20");
    expect((await request(`/transactions/${expense.id}`, "PUT", body, warning.token)).status).toBe(200);
    expect(await activeDate()).toBe(expected);
    const invalid = (await listCheckpoints(env.DB)).checkpoints.filter((c) => c.invalidatedAt);
    expect(invalid.every((c) => c.invalidatedFrom === date)).toBe(true);
    // Retrying the identical save does not invalidate another checkpoint.
    expect((await request(`/transactions/${expense.id}`, "PUT", body, warning.token)).status).toBe(200);
    expect(await activeDate()).toBe(expected);
  },
);
it("protects both old and new dates when a transaction moves across the boundary", async () => {
  await checkpoints();
  const body = { ...expense, date: "2026-10-22" };
  const warning = (await (await request(`/transactions/${expense.id}`, "PUT", body)).json())
    .checkpointWarning;
  expect(warning.affectedDate).toBe("2026-10-15");
  expect((await request(`/transactions/${expense.id}`, "PUT", body, warning.token)).status).toBe(200);
  expect(await activeDate()).toBe("2026-10-10");
  const earlier = { ...body, date: "2026-09-29" };
  const earlierWarning = (await (await request(`/transactions/${expense.id}`, "PUT", earlier)).json())
    .checkpointWarning;
  expect(earlierWarning.rollbackDate).toBeNull();
});
it("allows later changes and unchanged saves without invalidating checkpoints", async () => {
  await checkpoints();
  expect((await request(`/transactions/${expense.id}`, "PUT", expense)).status).toBe(200);
  expect(
    (await request("/transactions", "POST", { ...expense, id: "tx_later", date: "2026-10-21" })).status,
  ).toBe(201);
  expect(await activeDate()).toBe("2026-10-20");
});
it("warns for backdated additions and deletions, and deletion retries do not roll back further", async () => {
  await checkpoints();
  const add = await request("/transactions", "POST", { ...expense, id: "tx_backdated" });
  expect(add.status).toBe(409);
  const response = await request(`/transactions/${expense.id}`, "DELETE");
  const warning = (await response.json()).checkpointWarning;
  expect((await request(`/transactions/${expense.id}`, "DELETE", undefined, warning.token)).status).toBe(204);
  expect(await activeDate()).toBe("2026-10-10");
  expect((await request(`/transactions/${expense.id}`, "DELETE", undefined, warning.token)).status).toBe(204);
  expect(await activeDate()).toBe("2026-10-10");
});
it("does not apply a confirmation after another change or to a different operation", async () => {
  await checkpoints();
  const body = { ...expense, description: "Draft" };
  const warning = (await (await request(`/transactions/${expense.id}`, "PUT", body)).json())
    .checkpointWarning;
  expect((await request(`/transactions/${expense.id}`, "DELETE", undefined, warning.token)).status).toBe(409);
  expect(
    (await request("/transactions", "POST", { ...expense, id: "tx_new", date: "2026-10-22" })).status,
  ).toBe(201);
  expect((await request(`/transactions/${expense.id}`, "PUT", body, warning.token)).status).toBe(409);
  expect(await activeDate()).toBe("2026-10-20");
});
it("keeps checkpoint rollback atomic with financial writes when SQLite fails", async () => {
  await checkpoints();
  const body = { ...expense, description: "Failure" };
  const warning = (await (await request(`/transactions/${expense.id}`, "PUT", body)).json())
    .checkpointWarning;
  env.DB.connection.exec(
    "CREATE TRIGGER audit_fail BEFORE UPDATE OF description ON transactions BEGIN SELECT RAISE(ABORT, 'test failure'); END",
  );
  const before = await loadSnapshot(env.DB);
  expect((await request(`/transactions/${expense.id}`, "PUT", body, warning.token)).status).toBe(500);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(await activeDate()).toBe("2026-10-20");
});
it("rejects a race that creates a checkpoint between validation and financial commit", async () => {
  const protection = await protectCheckpoint(env.DB, "2026-10-15");
  await mark("2026-10-20");
  await expect(
    protection.batch([env.DB.prepare("DELETE FROM transactions WHERE id=?").bind(expense.id)]),
  ).rejects.toThrow();
  expect((await loadSnapshot(env.DB)).transactions.some((t) => t.id === expense.id)).toBe(true);
  expect(await activeDate()).toBe("2026-10-20");
});
it("warns before undoing an entry in a reconciled period", async () => {
  await checkpoints();
  const history = await (await request("/transaction-history")).json();
  const row = history.entries.find((entry: { transactionId: string }) => entry.transactionId === expense.id);
  const warningResponse = await request(`/transaction-history/${row.id}/undo`, "POST", {});
  expect(warningResponse.status).toBe(409);
  const warning = (await warningResponse.json()).checkpointWarning;
  expect((await request(`/transaction-history/${row.id}/undo`, "POST", {}, warning.token)).status).toBe(200);
  expect(await activeDate()).toBe("2026-10-10");
});
it("protects opening corrections but allows cosmetic changes", async () => {
  await checkpoints();
  const account = fixture.accounts[0];
  expect((await request(`/accounts/${account.id}`, "PUT", { ...account, name: "Renamed HDFC" })).status).toBe(
    200,
  );
  expect(await activeDate()).toBe("2026-10-20");
  const body = { ...account, openingBalance: 5 };
  const warning = (await (await request(`/accounts/${account.id}`, "PUT", body)).json()).checkpointWarning;
  expect(warning.rollbackDate).toBeNull();
  expect((await request(`/accounts/${account.id}`, "PUT", body, warning.token)).status).toBe(200);
  expect(await activeDate()).toBeNull();
});
it("clears reconciliation on a confirmed JSON restore and preserves safe restore retries", async () => {
  await checkpoints();
  const backup = createBackup(fixture);
  const preview = await (await request("/backup/preview", "POST", backup)).json();
  const body = {
    backup,
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
    confirm: "REPLACE",
  };
  const response = await request("/backup/restore", "POST", body);
  expect(response.status, await response.clone().text()).toBe(409);
  const warning = (await response.json()).checkpointWarning;
  expect(warning.rollbackDate).toBeNull();
  expect((await request("/backup/restore", "POST", body, warning.token)).status).toBe(200);
  expect(await activeDate()).toBeNull();
  expect((await request("/backup/restore", "POST", body, warning.token)).status).toBe(200);
});
it("rolls back restored books and checkpoint invalidation when the final restore receipt fails", async () => {
  await checkpoints();
  const backup = createBackup(fixture);
  const preview = await (await request("/backup/preview", "POST", backup)).json();
  const body = {
    backup,
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
    confirm: "REPLACE",
  };
  const warning = (await (await request("/backup/restore", "POST", body)).json()).checkpointWarning;
  const before = await loadSnapshot(env.DB);
  const checkpointState = await listCheckpoints(env.DB);
  env.DB.connection.exec(
    "CREATE TRIGGER fail_restore_receipt BEFORE UPDATE OF last_restore_id ON ledger_state BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
  );
  expect((await request("/backup/restore", "POST", body, warning.token)).status).toBe(500);
  expect(await loadSnapshot(env.DB)).toEqual(before);
  expect(await listCheckpoints(env.DB)).toEqual(checkpointState);
  env.DB.connection.exec("DROP TRIGGER fail_restore_receipt");
  expect((await request("/backup/restore", "POST", body, warning.token)).status).toBe(200);
  expect((await request("/backup/restore", "POST", body, warning.token)).status).toBe(200);
});

it("rejects future/backwards/stale checkpoint requests", async () => {
  await checkpoints();
  const page = await listCheckpoints(env.DB);
  for (const date of ["2099-01-01", "2026-10-10", "2026-02-30"]) {
    expect(
      (
        await request("/checkpoints", "POST", {
          id: crypto.randomUUID(),
          date,
          expectedRevision: page.revision,
        })
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await request("/checkpoints", "POST", {
        id: crypto.randomUUID(),
        date: "2026-10-21",
        expectedRevision: page.revision - 1,
      })
    ).status,
  ).toBe(409);
});
it("does not resurrect invalidated checkpoints when reconciling again", async () => {
  await checkpoints();
  const warning = (await (await request(`/transactions/${expense.id}`, "DELETE")).json()).checkpointWarning;
  await request(`/transactions/${expense.id}`, "DELETE", undefined, warning.token);
  await mark("2026-10-20");
  const sameDate = (await listCheckpoints(env.DB)).checkpoints.filter((c) => c.date === "2026-10-20");
  expect(sameDate).toHaveLength(2);
  expect(sameDate.filter((c) => !c.invalidatedAt)).toHaveLength(1);
});

it("refuses to reconcile over pending Inbox entries but permits a date before them", async () => {
  env.DB.connection
    .prepare(
      `INSERT INTO inbox_entries(id,date,amount_paise,account_id,direction,narration_hint,received_at)
    VALUES(?, '2026-10-15', 100, 'acc_hdfc', 'debit', '', ?)`,
    )
    .run(crypto.randomUUID(), new Date().toISOString());
  await mark("2026-09-30");
  const page = await listCheckpoints(env.DB);
  const response = await request("/checkpoints", "POST", {
    id: crypto.randomUUID(),
    date: "2026-10-20",
    expectedRevision: page.revision,
  });
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("pending Inbox entries");
  expect(await activeDate()).toBe("2026-09-30");
});

it("protects approval of a backdated imported entry and leaves it pending when not confirmed", async () => {
  await checkpoints();
  const id = crypto.randomUUID();
  env.DB.connection
    .prepare(
      `INSERT INTO inbox_entries(id,date,amount_paise,account_id,direction,narration_hint,received_at)
    VALUES(?, '2026-10-15', 1001, 'acc_hdfc', 'debit', '', ?)`,
    )
    .run(id, new Date().toISOString());
  const body = { ...expense, id: `tx_${id}` };
  const response = await request(`/inbox/${id}/approve`, "POST", body);
  expect(response.status).toBe(409);
  expect(env.DB.connection.prepare("SELECT id FROM inbox_entries WHERE id=?").get(id)).toBeTruthy();
  const warning = (await response.json()).checkpointWarning;
  expect((await request(`/inbox/${id}/approve`, "POST", body, warning.token)).status).toBe(201);
  expect(env.DB.connection.prepare("SELECT id FROM inbox_entries WHERE id=?").get(id)).toBeUndefined();
  expect(await activeDate()).toBe("2026-10-10");
});

it("protects adding or deleting a historical opening balance", async () => {
  await checkpoints();
  const account = {
    id: "acc_new",
    name: "Historic cash",
    kind: "cash",
    openingBalance: 10,
    openedOn: "2026-10-15",
  };
  const response = await request("/accounts", "POST", account);
  expect(response.status).toBe(409);
  const warning = (await response.json()).checkpointWarning;
  expect((await request("/accounts", "POST", account, warning.token)).status).toBe(201);
  expect(await activeDate()).toBe("2026-10-10");
  await mark("2026-10-20");
  const removal = await request(`/ledgers/${account.id}`, "DELETE");
  const removalWarning = (await removal.json()).checkpointWarning;
  expect((await request(`/ledgers/${account.id}`, "DELETE", undefined, removalWarning.token)).status).toBe(
    200,
  );
  expect(await activeDate()).toBe("2026-10-10");
});
