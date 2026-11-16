import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SqliteDatabase } from "../db/sqlite";
import { beforeEach, expect, it, vi } from "vitest";
import { env } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { loadSnapshot } from "../db/repository";
import { clearInbox, listInbox } from "../api/inbox";
import {
  createAgentCredential,
  authenticateAgent,
  importAgentInbox,
  revokeAgentCredential,
  setAgentEnabled,
  getAgentSettings,
} from "../api/agent-import";
import { saveTransaction } from "../api/ledger";
import { previewRestore, restoreBackup } from "../api/backup";
import { createBackup } from "../../shared/backup";

const emails = new Set(["owner@example.test"]);
const entry = {
  id: "message-1:transaction-1",
  date: "2026-10-03",
  amount: 125.5,
  account: "HDFC",
  direction: "debit",
  narration: "Shop",
};
const batch = (entries: unknown[] = [entry]) => ({ version: 1, source: "gmail:personal", entries });
let credential: Awaited<ReturnType<typeof createAgentCredential>>;
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  credential = await createAgentCredential(env.DB, { name: "Gemini" }, "owner@example.test");
});
const deliver = (body: unknown = batch()) => importAgentInbox(env.DB, credential.credential.id, body);

it("stores only a token digest, permits scoped authentication and rejects forged/revoked/removed-owner tokens", async () => {
  const row = await env.DB.prepare("SELECT token_hash FROM agent_import_credentials").first();
  expect(JSON.stringify(row)).not.toContain(credential.token);
  expect(await authenticateAgent(env.DB, `Bearer ${credential.token}`, emails)).toBe(
    credential.credential.id,
  );
  await expect(authenticateAgent(env.DB, undefined, emails)).rejects.toMatchObject({ status: 401 });
  await expect(
    authenticateAgent(env.DB, `Bearer ${credential.token.slice(0, -1)}z`, emails),
  ).rejects.toMatchObject({ status: 401 });
  await expect(authenticateAgent(env.DB, `Bearer ${credential.token}`, new Set())).rejects.toMatchObject({
    status: 401,
  });
  await revokeAgentCredential(env.DB, credential.credential.id);
  await expect(authenticateAgent(env.DB, `Bearer ${credential.token}`, emails)).rejects.toMatchObject({
    status: 401,
  });
  await expect(deliver()).rejects.toMatchObject({ status: 403 });
  expect(await listInbox(env.DB)).toEqual([]);
});

it("stages entries without changing the ledger, reports duplicates and preserves identities after clear/discard", async () => {
  const before = await loadSnapshot(env.DB);
  const result = await deliver();
  expect(result).toMatchObject({
    imported: 1,
    alreadyReceived: 0,
    entries: [{ id: entry.id, status: "accepted" }],
  });
  expect(await loadSnapshot(env.DB)).toEqual(before);
  const retried = await deliver();
  expect(retried).toMatchObject({
    imported: 0,
    alreadyReceived: 1,
    entries: [{ inboxId: result.entries[0].inboxId, status: "already_received" }],
  });
  await env.DB.prepare("DELETE FROM inbox_entries WHERE id = ?").bind(result.entries[0].inboxId).run();
  expect((await deliver()).imported).toBe(0);
  await deliver(batch([{ ...entry, id: "message-2:transaction-1" }]));
  await clearInbox(env.DB, { ids: (await listInbox(env.DB)).map((item) => item.id) });
  expect((await deliver(batch([entry, { ...entry, id: "message-2:transaction-1" }]))).alreadyReceived).toBe(
    2,
  );
  expect(await listInbox(env.DB)).toEqual([]);
});

it("keeps retry protection after approval, credential rotation and ledger restore", async () => {
  const { entries } = await deliver();
  const template = fixture.transactions.find((tx) => tx.type === "expense")!;
  await saveTransaction(
    env.DB,
    { ...template, id: `tx_${entries[0].inboxId}` },
    "create",
    entries[0].inboxId,
  );
  await revokeAgentCredential(env.DB, credential.credential.id);
  credential = await createAgentCredential(env.DB, { name: "Replacement" }, "owner@example.test");
  expect((await deliver()).alreadyReceived).toBe(1);
  const backup = createBackup(fixture);
  const preview = await previewRestore(env.DB, backup);
  await restoreBackup(env.DB, {
    backup,
    confirm: "REPLACE",
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
  });
  expect((await deliver()).alreadyReceived).toBe(1);
  expect(await listInbox(env.DB)).toEqual([]);
});

it("rejects conflicts and invalid rows atomically, without overwriting existing entries", async () => {
  await deliver();
  await expect(
    deliver(
      batch([
        { ...entry, id: "new" },
        { ...entry, amount: 200 },
      ]),
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(await listInbox(env.DB)).toHaveLength(1);
  await expect(
    deliver(
      batch([
        { ...entry, id: "new" },
        { ...entry, id: "bad", account: "Unknown" },
      ]),
    ),
  ).rejects.toMatchObject({ status: 400 });
  await expect(deliver(batch([entry, entry]))).rejects.toMatchObject({ status: 400 });
  await expect(deliver({ ...batch(), arbitrary: "extra" })).rejects.toMatchObject({ status: 400 });
  const pending = await listInbox(env.DB);
  expect(pending).toHaveLength(1);
  for (const invalid of [
    { account: "hdfc" },
    { amount: 1.001 },
    { amount: 0 },
    { date: "03-10-2026" },
    { date: "2026-02-30" },
    { date: "9999-12-31" },
    { date: "2026-03-31" },
    { direction: "out" },
    { narration: "x".repeat(501) },
    { extra: 1 },
  ]) {
    await expect(
      deliver(
        batch([
          { ...entry, id: "new-valid" },
          { ...entry, id: "new-invalid", ...invalid },
        ]),
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(await listInbox(env.DB)).toEqual(pending);
  }
  await env.DB.prepare("UPDATE ledgers SET archived = 1 WHERE id = 'acc_hdfc'").run();
  await expect(deliver(batch([{ ...entry, id: "archived-account" }]))).rejects.toMatchObject({ status: 400 });
  expect(await listInbox(env.DB)).toEqual(pending);
});

it("allows empty successful checks, pauses agent imports independently and bounds requests", async () => {
  const before = await getAgentSettings(env.DB);
  expect(before).toMatchObject({ enabled: true, lastCheckedAt: null, lastImportAt: null });
  expect(await deliver(batch([]))).toMatchObject({ imported: 0, entries: [] });
  expect(await getAgentSettings(env.DB)).toMatchObject({
    lastCheckedAt: expect.any(String),
    lastImportAt: null,
  });
  await setAgentEnabled(env.DB, false);
  await expect(deliver()).rejects.toMatchObject({ status: 403 });
  await expect(authenticateAgent(env.DB, `Bearer ${credential.token}`, emails)).rejects.toMatchObject({
    status: 403,
  });
  await setAgentEnabled(env.DB, true);
  const clock = vi.spyOn(Date, "now").mockReturnValue(1794700800000);
  try {
    for (let i = 0; i < 30; i++) await authenticateAgent(env.DB, `Bearer ${credential.token}`, emails);
    await expect(authenticateAgent(env.DB, `Bearer ${credential.token}`, emails)).rejects.toMatchObject({
      status: 429,
    });
  } finally {
    clock.mockRestore();
  }
});

it("handles simultaneous retries and preserves all-or-nothing writes on database failures", async () => {
  const results = await Promise.all([deliver(), deliver()]);
  expect(results.reduce((sum, result) => sum + result.imported, 0)).toBe(1);
  expect(await listInbox(env.DB)).toHaveLength(1);
  await env.DB.exec(
    "CREATE TRIGGER reject_agent BEFORE INSERT ON inbox_entries WHEN NEW.narration_hint = 'Reject row' BEGIN SELECT RAISE(ABORT, 'Test rejection'); END",
  );
  await expect(
    deliver(
      batch([
        { ...entry, id: "another" },
        { ...entry, id: "rejected", narration: "Reject row" },
      ]),
    ),
  ).rejects.toThrow();
  expect(await listInbox(env.DB)).toHaveLength(1);
  expect((await env.DB.prepare("SELECT count(*) AS n FROM agent_inbox_receipts").first())?.n).toBe(1);
});

it("rejects concurrent conflicting IDs atomically using the database identity guard", async () => {
  const results = await Promise.allSettled([deliver(), deliver(batch([{ ...entry, amount: 999 }]))]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const failure = results.find((result) => result.status === "rejected");
  expect(failure?.status === "rejected" && failure.reason).toMatchObject({ status: 409 });
  expect(await listInbox(env.DB)).toHaveLength(1);
});

it("recognizes a duplicate without requiring an account that is still active", async () => {
  await deliver();
  await env.DB.prepare("UPDATE ledgers SET archived = 1 WHERE name = 'HDFC'").run();
  expect((await deliver()).alreadyReceived).toBe(1);
});

it("enforces the full 100-entry limit in one bounded batch", async () => {
  const entries = Array.from({ length: 100 }, (_, index) => ({
    ...entry,
    id: `message-${index}:transaction-1`,
  }));
  expect((await deliver(batch(entries))).imported).toBe(100);
  expect((await deliver(batch(entries))).alreadyReceived).toBe(100);
  await expect(deliver(batch([...entries, { ...entry, id: "overflow" }]))).rejects.toMatchObject({
    status: 400,
  });
});

it("does not expose token digests in settings", async () => {
  expect(JSON.stringify(await getAgentSettings(env.DB))).not.toMatch(/token|hash|owner_email/);
});

it("adds agent imports to the previous schema without changing manual settings, pending entries or the ledger", async () => {
  const prior = new SqliteDatabase(":memory:");
  try {
    const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".sql") && name < "0015")
      .sort())
      prior.connection.exec(readFileSync(directory + name, "utf8"));
    await bootstrapLocalDatabase(prior, fixture);
    await prior
      .prepare("UPDATE import_preferences SET enabled_methods = ? WHERE id = 1")
      .bind('["google-sheets"]')
      .run();
    const { id: _id, ...hint } = entry;
    void _id;
    await prior
      .prepare(
        `INSERT INTO inbox_entries
      (id,date,amount_paise,account_id,direction,narration_hint,received_at) VALUES (?,?,?,?,?,?,?)`,
      )
      .bind(
        crypto.randomUUID(),
        hint.date,
        12550,
        "acc_hdfc",
        hint.direction,
        hint.narration,
        new Date().toISOString(),
      )
      .run();
    const before = await loadSnapshot(prior);
    const legacyInbox = async () =>
      (
        await prior
          .prepare(
            `SELECT id,date,amount_paise/100.0 AS amount,
      account_id AS accountId,direction,narration_hint AS narrationHint,received_at AS receivedAt FROM inbox_entries`,
          )
          .all()
      ).results;
    const pending = await legacyInbox();
    prior.connection.exec(readFileSync(directory + "0015_agent_inbox_imports.sql", "utf8"));
    expect(await loadSnapshot(prior)).toEqual(before);
    expect(await legacyInbox()).toEqual(pending);
    expect(
      await prior.prepare("SELECT enabled_methods FROM import_preferences").first("enabled_methods"),
    ).toBe('["google-sheets"]');
    expect(await getAgentSettings(prior)).toMatchObject({ enabled: true, credentials: [] });
    prior.connection.exec(readFileSync(directory + "0016_stormy_khan.sql", "utf8"));
    expect(await loadSnapshot(prior)).toEqual(before);
    expect(await legacyInbox()).toEqual(pending);
    expect(await getAgentSettings(prior)).toMatchObject({ enabled: true, credentials: [] });
    expect(
      prior.connection
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('import_preferences', 'inbox_local_receipts', 'inbox_sheet_receipts')",
        )
        .all(),
    ).toEqual([]);
    prior.connection.exec(readFileSync(directory + "0017_agent_review_safe_delivery.sql", "utf8"));
    expect(await listInbox(prior)).toEqual(pending);
    expect(await loadSnapshot(prior)).toEqual(before);
    expect(prior.connection.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    prior.close();
  }
});

it("deduplicates the same bank event across sources, within batches and concurrent calls", async () => {
  const referenced = { ...entry, bankReference: "BANK-UNIQUE-123" };
  const first = await deliver(
    batch([referenced, { ...referenced, id: "other-message", narration: "Other wording" }]),
  );
  expect(first).toMatchObject({ imported: 1, alreadyReceived: 1 });
  expect(first.entries[0].inboxId).toBe(first.entries[1].inboxId);
  expect(await listInbox(env.DB)).toHaveLength(1);
  const concurrent = await Promise.all([
    deliver({ ...batch([{ ...referenced, id: "message-3" }]), source: "gmail:other-alias" }),
    deliver(batch([{ ...referenced, id: "message-4" }])),
  ]);
  expect(concurrent.every((receipt) => receipt.alreadyReceived === 1)).toBe(true);
  expect(await listInbox(env.DB)).toHaveLength(1);
  await clearInbox(env.DB, { ids: first.entries.map((row) => row.inboxId) });
  expect((await deliver(batch([{ ...referenced, id: "message-5" }]))).alreadyReceived).toBe(1);
  expect(await listInbox(env.DB)).toHaveLength(0);
});

it("rejects conflicting bank references atomically and keeps distinct same-amount payments", async () => {
  const referenced = { ...entry, bankReference: "BANK-UNIQUE-123" };
  await deliver(batch([referenced]));
  await expect(deliver(batch([{ ...referenced, id: "changed", amount: 999 }]))).rejects.toMatchObject({
    status: 409,
  });
  expect(await listInbox(env.DB)).toHaveLength(1);
  expect(
    (await deliver(batch([{ ...referenced, id: "another-payment", bankReference: "BANK-UNIQUE-456" }])))
      .imported,
  ).toBe(1);
  expect(
    (
      await deliver(
        batch([
          { ...entry, id: "without-ref-1" },
          { ...entry, id: "without-ref-2" },
        ]),
      )
    ).imported,
  ).toBe(2);
});

it("deduplicates concurrent first deliveries with one bank reference", async () => {
  const referenced = { ...entry, bankReference: "BANK-RACE" };
  const results = await Promise.all([
    deliver(batch([referenced])),
    deliver({ ...batch([{ ...referenced, id: "other-alert" }]), source: "other-mailbox-alias" }),
  ]);
  expect(results.reduce((sum, result) => sum + result.imported, 0)).toBe(1);
  expect(results.reduce((sum, result) => sum + result.alreadyReceived, 0)).toBe(1);
  expect(await listInbox(env.DB)).toHaveLength(1);
});

it("deduplicates simultaneous new message IDs with one bank reference atomically", async () => {
  const make = (id: string) => batch([{ ...entry, id, bankReference: "BANK-CONCURRENT" }]);
  const receipts = await Promise.all([deliver(make("first")), deliver(make("second"))]);
  expect(receipts.reduce((sum, receipt) => sum + receipt.imported, 0)).toBe(1);
  expect(receipts.reduce((sum, receipt) => sum + receipt.alreadyReceived, 0)).toBe(1);
  expect(receipts[0].entries[0].inboxId).toBe(receipts[1].entries[0].inboxId);
  expect(await listInbox(env.DB)).toHaveLength(1);
});

it("rejects conflicting reference details atomically while retaining distinct legitimate events", async () => {
  await deliver(batch([{ ...entry, bankReference: "BANK-REFERENCE" }]));
  await expect(
    deliver(
      batch([
        { ...entry, id: "unrelated", bankReference: "BANK-NEW" },
        { ...entry, id: "conflict", amount: 999, bankReference: "BANK-REFERENCE" },
      ]),
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(await listInbox(env.DB)).toHaveLength(1);
  expect(
    (await deliver(batch([{ ...entry, id: "distinct", bankReference: "BANK-DISTINCT" }]))).imported,
  ).toBe(1);
  expect(await listInbox(env.DB)).toHaveLength(2);
});
