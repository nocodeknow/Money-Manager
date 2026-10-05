import { normalizeSnapshot } from "../../shared/snapshot";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import app from "../index";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot, loadSnapshotWithState } from "../db/repository";
import { createBackup, parseBackup, MAX_BACKUP_BYTES, type RestorePreview } from "../../shared/backup";
import { fixture } from "../../src/test/fixtures/ledger";
import { balancesAsOf, categoryTotals, netWorthAsOf } from "../../src/lib/ledger";
import { restoreBackup } from "../api/backup";

const request = (path: string, body?: unknown) =>
  app.request(
    `http://ledger.local/api${path}`,
    {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    },
    env,
  );
async function restoreInput(backup = createBackup(fixture)) {
  const response = await request("/backup/preview", backup);
  expect(response.status).toBe(200);
  const preview: RestorePreview = await response.json();
  return {
    backup,
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
    confirm: "REPLACE" as const,
  };
}
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("reloads bounded read groups with more than 2 MiB of escaped text without changing field or allocation order", async () => {
  const target = structuredClone(fixture);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  target.transactions = Array.from({ length: 100 }, (_, index) => ({
    ...original,
    id: `tx_text_${String(index).padStart(3, "0")}`,
    description: `Quotes ' " and ₹ · ${index}`,
    note: "\u0001".repeat(4000),
  }));
  const backup = createBackup(target);
  expect(new TextEncoder().encode(JSON.stringify(backup)).byteLength).toBeGreaterThan(2 * 1024 * 1024);
  expect((await request("/backup/restore", await restoreInput(backup))).status).toBe(200);
  expect(await (await request("/snapshot")).json()).toEqual(backup.data);
  expect(parseBackup(await (await request("/backup")).json()).data).toEqual(backup.data);
  expect((await loadSnapshot(env.DB, "tx_text_050")).transactions).toEqual([
    backup.data.transactions.find((tx) => tx.id === "tx_text_050"),
  ]);
});

it("exports the latest database snapshot with version, currency, India date and no internal metadata", async () => {
  await env.DB.prepare("UPDATE ledgers SET name = 'Updated savings' WHERE id='acc_hdfc'").run();
  const response = await request("/backup");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Content-Disposition")).toMatch(/attachment; filename="money-manager-backup-/);
  const backup = parseBackup(await response.json());
  expect(backup).toMatchObject({
    app: "money-manager-backup",
    version: 1,
    currency: "INR",
    timezone: "Asia/Kolkata",
  });
  expect(backup.exportedAt).toBeDefined();
  expect(backup.data).toEqual(await loadSnapshot(env.DB));
  expect(backup).not.toHaveProperty("revision");
  expect(backup).not.toHaveProperty("bootstrap");
  expect(createBackup(fixture, new Date("2026-10-03T20:00:00Z")).exportedOn).toBe("2026-10-04");
});
it("previews and restores every field, archived history and out-of-order category parents", async () => {
  const target = structuredClone(fixture);
  target.accounts[0] = {
    ...target.accounts[0],
    name: " Restored savings ",
    kind: "wallet",
    detail: " Quotes ' and ? with ₹ ",
    openingBalance: -20.01,
    openedOn: "2026-03-01",
    archived: true,
  };
  target.people[0] = { ...target.people[0], openingBalance: -0.01, archived: true };
  target.categories.unshift({
    id: "exp_food",
    name: "Meals",
    kind: "expense",
    parentId: "exp_daily",
    archived: true,
  });
  target.categories.forEach((category) => {
    if (category.kind === "expense") category.archived = true;
  });
  target.transactions[0].note = " A restored note with ₹ and \n another line ";
  const backup = createBackup(target);
  expect(backup.data).toEqual(normalizeSnapshot(target));
  const input = await restoreInput(backup);
  const before = await loadSnapshot(env.DB);
  const preview: RestorePreview = await (await request("/backup/preview", backup)).json();
  expect(preview.current).toMatchObject({ accounts: 4, people: 2, categories: 3, transactions: 4 });
  expect(preview.incoming).toMatchObject({ categories: 4, transactions: 4, archived: 5 });
  expect(await loadSnapshot(env.DB)).toEqual(before);
  const response = await request("/backup/restore", input);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(backup.data);
  const after = await loadSnapshot(env.DB);
  expect(after).toEqual(backup.data);
  expect(balancesAsOf(after.accounts, after.people, after.transactions, "2026-09-30")).toEqual(
    balancesAsOf(backup.data.accounts, backup.data.people, backup.data.transactions, "2026-09-30"),
  );
  expect(categoryTotals(after.transactions, "expense", new Set(["2026-09"]))).toEqual(
    categoryTotals(before.transactions, "expense", new Set(["2026-09"])),
  );
  expect((await parseBackup(await (await request("/backup")).json())).data).toEqual(backup.data);
});
it("rejects malformed, unsupported and inconsistent backups before any write", async () => {
  const backup = createBackup(fixture),
    before = await loadSnapshotWithState(env.DB);
  const invalids: unknown[] = [
    { ...backup, version: 2 },
    { ...backup, currency: "USD" },
    { ...backup, injected: true },
    { ...backup, data: { ...backup.data, transactions: undefined } },
    fixture,
  ];
  const change = (mutate: (copy: typeof backup) => void) => {
    const copy = structuredClone(backup);
    mutate(copy);
    invalids.push(copy);
  };
  change((copy) => {
    copy.data.accounts.push(copy.data.accounts[0]);
  });
  change((copy) => {
    copy.data.transactions[0].lines[0].ledgerId = "per_missing";
  });
  change((copy) => {
    copy.data.transactions[0].lines[0].debit += 0.01;
  });
  change((copy) => {
    copy.data.accounts[0].openingBalance = 1.001;
  });
  change((copy) => {
    copy.data.categories[0].parentId = "exp_others";
  });
  change((copy) => {
    copy.data.categories[0].archived = true;
  });
  change((copy) => {
    copy.data.transactions[0].date = "2026-02-30";
  });
  change((copy) => {
    copy.data.accounts[0].openedOn = "2026-12-01";
  });
  change((copy) => {
    copy.data.transactions[0].amount += 1;
  });
  for (const invalid of invalids) {
    expect((await request("/backup/preview", invalid)).status).toBe(400);
    expect(
      (
        await request("/backup/restore", {
          backup: invalid,
          expectedRevision: before.state.revision,
          requestId: crypto.randomUUID(),
          confirm: "REPLACE",
        })
      ).status,
    ).toBe(400);
  }
  expect(await loadSnapshotWithState(env.DB)).toEqual(before);
});
it("keeps the original ledger and revision if a late posting fails", async () => {
  const target = createBackup(fixture);
  target.data.transactions[0].description = "Reject restored post";
  const input = await restoreInput(target),
    before = await loadSnapshotWithState(env.DB);
  await env.DB.exec(
    "CREATE TRIGGER reject_restore_post BEFORE UPDATE OF posted ON transactions WHEN NEW.posted=1 AND NEW.description='Reject restored post' BEGIN SELECT RAISE(ABORT,'Test rejection'); END;",
  );
  const response = await request("/backup/restore", input);
  expect(response.status).toBe(500);
  expect(await loadSnapshotWithState(env.DB)).toEqual(before);
});
it("protects newer account, category, transaction and journal edits from stale restore confirmations", async () => {
  for (const sql of [
    "UPDATE ledgers SET name='Changed' WHERE id='acc_hdfc'",
    "UPDATE ledgers SET archived=1 WHERE id='exp_others'",
    "DELETE FROM transactions WHERE id='tx_transfer'",
  ]) {
    const input = await restoreInput();
    await env.DB.prepare(sql).run();
    const changed = await loadSnapshotWithState(env.DB);
    expect((await request("/backup/restore", input)).status).toBe(409);
    expect(await loadSnapshotWithState(env.DB)).toEqual(changed);
  }
});
it("checks the revision inside the atomic write when another edit lands after the read", async () => {
  const input = await restoreInput();
  const batch = env.DB.batch.bind(env.DB);
  let changed = false;
  const binding: D1Database = {
    prepare: env.DB.prepare.bind(env.DB),
    exec: env.DB.exec.bind(env.DB),
    dump: env.DB.dump.bind(env.DB),
    withSession: env.DB.withSession.bind(env.DB),
    batch: async (statements) => {
      if (!changed && statements.length > 4) {
        changed = true;
        await env.DB.prepare("UPDATE ledgers SET name='Concurrent edit' WHERE id='acc_hdfc'").run();
      }
      return batch(statements);
    },
  };
  await expect(restoreBackup(binding, input)).rejects.toThrow("changed after review");
  expect((await loadSnapshot(env.DB)).accounts[0].name).toBe("Concurrent edit");
  expect((await loadSnapshot(env.DB)).transactions).toEqual(normalizeSnapshot(fixture).transactions);
});
it("makes retries safe after a lost response and never replays over subsequent changes", async () => {
  const backup = createBackup(fixture);
  backup.data.accounts[0].openingBalance = 0;
  const input = await restoreInput(backup);
  expect((await request("/backup/restore", input)).status).toBe(200);
  const after = await loadSnapshotWithState(env.DB);
  expect((await request("/backup/restore", input)).status).toBe(200);
  expect(await loadSnapshotWithState(env.DB)).toEqual(after);
  const different = structuredClone(input);
  different.backup.data.accounts[0].name = "Different file";
  expect((await request("/backup/restore", different)).status).toBe(409);
  await env.DB.prepare("UPDATE ledgers SET name='Newer change' WHERE id='acc_hdfc'").run();
  const changed = await loadSnapshotWithState(env.DB);
  expect((await request("/backup/restore", input)).status).toBe(409);
  expect(await loadSnapshotWithState(env.DB)).toEqual(changed);
});
it("requires explicit replacement confirmation and can restore a deliberately empty ledger", async () => {
  const backup = createBackup({ accounts: [], people: [], categories: [], transactions: [] });
  const input = await restoreInput(backup);
  expect((await request("/backup/restore", { ...input, confirm: "" })).status).toBe(400);
  expect((await request("/backup/restore", input)).status).toBe(200);
  expect(await loadSnapshot(env.DB)).toEqual(backup.data);
  await expect(bootstrapLocalDatabase(env.DB, fixture)).rejects.toThrow("different snapshot");
});
it("accepts the earlier full JSON export format without treating arbitrary imports as backups", async () => {
  const legacy = { app: "money-manager-local-ledger", exportedFor: "2026-10-03", ...fixture };
  const preview = await request("/backup/preview", legacy);
  expect(preview.status).toBe(200);
  const input = await restoreInput(parseBackup(legacy));
  expect((await request("/backup/restore", input)).status).toBe(200);
  expect(await loadSnapshot(env.DB)).toEqual(normalizeSnapshot(fixture));
});
it("restores 1500 synthetic entries within the free-tier query and bound-value limits", async () => {
  const target = structuredClone(fixture);
  target.transactions = Array.from({ length: 1500 }, (_, i) => ({
    ...structuredClone(fixture.transactions[i % 4]),
    id: `tx_bulk_${i}`,
    note: "A note ".repeat(100),
  }));
  const input = await restoreInput(createBackup(target));
  const batch = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, "batch").mockImplementation((statements) => {
    expect(statements.length).toBeLessThanOrEqual(40);
    return batch(statements);
  });
  try {
    const response = await request("/backup/restore", input);
    expect(response.status).toBe(200);
    expect((await loadSnapshot(env.DB)).transactions).toHaveLength(1500);
    const loaded = await loadSnapshot(env.DB);
    expect(netWorthAsOf(loaded.accounts, loaded.people, loaded.transactions, "2026-09-30")).toEqual(
      netWorthAsOf(target.accounts, target.people, target.transactions, "2026-09-30"),
    );
  } finally {
    spy.mockRestore();
  }
});
it("bounds backup bodies while leaving ordinary transaction request limits unchanged", async () => {
  const response = await app.request(
    "http://ledger.local/api/backup/preview",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: " ".repeat(MAX_BACKUP_BYTES + 1025),
    },
    env,
  );
  expect(response.status).toBe(413);
  const regular = await app.request(
    "http://ledger.local/api/transactions",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: " ".repeat(65537) },
    env,
  );
  expect(regular.status).toBe(413);
  expect(await loadSnapshot(env.DB)).toEqual(normalizeSnapshot(fixture));
});

it("rejects a backup with entries on a parent before replacing any data", async () => {
  const before = await loadSnapshot(env.DB);
  const backup = createBackup(fixture);
  backup.data.categories.push({
    id: "exp_invalid_child",
    name: "Child",
    kind: "expense",
    parentId: "exp_others",
  });
  const response = await request("/backup/preview", backup);
  expect(response.status).toBe(400);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
