import { beforeEach, expect, it } from "vitest";
import { env } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { readAgentReviewPage } from "../api/agent-review";
import { createAgentCredential, importAgentInbox } from "../api/agent-import";
import { agentTransactionPageSchema, agentInboxPageSchema } from "../../shared/agent-review";
import { loadSnapshot } from "../db/repository";
import { saveTransaction } from "../api/ledger";
let credentialId = "";
const entry = {
  id: "message:1",
  date: "2026-10-03",
  amount: 125.5,
  account: "HDFC",
  direction: "debit",
  narration: "Shop",
  bankReference: "BANK-1",
};
const submit = (entries: unknown[], reviewed?: unknown) =>
  importAgentInbox(env.DB, credentialId, {
    version: 1,
    source: "gmail:primary",
    entries,
    ...(reviewed ? { reviewed } : {}),
  });
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  credentialId = (await createAgentCredential(env.DB, { name: "Read test" }, "owner@example.test")).credential
    .id;
});
it("reads every transaction with stable keyset pages, journal movements and no mutation", async () => {
  const before = await loadSnapshot(env.DB);
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = agentTransactionPageSchema.parse(
      await readAgentReviewPage(env.DB, "transactions", { limit: 1, ...(cursor ? { cursor } : {}) }),
    );
    ids.push(...page.transactions.map((tx) => tx.id));
    expect(page.transactions[0].lines.every((line) => line.ledgerName.length > 0)).toBe(true);
    expect(JSON.stringify(page)).not.toContain("openingBalance");
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(new Set(ids).size).toBe(fixture.transactions.length);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
it("defaults to after the checkpoint, permits explicit earlier comparisons, and flags late entries", async () => {
  await env.DB.prepare("INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES(?,?,?)")
    .bind(crypto.randomUUID(), "2026-10-05", new Date().toISOString())
    .run();
  expect(
    agentTransactionPageSchema.parse(await readAgentReviewPage(env.DB, "transactions", {})).transactions,
  ).toHaveLength(0);
  expect(
    agentTransactionPageSchema.parse(
      await readAgentReviewPage(env.DB, "transactions", { after: "2026-01-01" }),
    ).transactions,
  ).toHaveLength(4);
  await submit([entry]);
  const inbox = agentInboxPageSchema.parse(
    await readAgentReviewPage(env.DB, "inbox", { after: "2026-01-01" }),
  );
  expect(inbox.entries[0]).toMatchObject({ bankReference: "BANK-1", account: "HDFC" });
  const { listInbox } = await import("../api/inbox");
  expect((await listInbox(env.DB))[0].reconciledThrough).toBe("2026-10-05");
});
it("rejects stale pages after ledger, Inbox or checkpoint changes", async () => {
  const first = agentTransactionPageSchema.parse(
    await readAgentReviewPage(env.DB, "transactions", { limit: 1 }),
  );
  await submit([entry]);
  await expect(
    readAgentReviewPage(env.DB, "transactions", { cursor: first.nextCursor! }),
  ).rejects.toMatchObject({ status: 409 });
  const fresh = agentTransactionPageSchema.parse(
    await readAgentReviewPage(env.DB, "transactions", { limit: 1 }),
  );
  await env.DB.prepare("UPDATE ledger_state SET revision=revision+1 WHERE id=1").run();
  await expect(
    readAgentReviewPage(env.DB, "transactions", { cursor: fresh.nextCursor! }),
  ).rejects.toMatchObject({ status: 409 });
  const again = agentTransactionPageSchema.parse(
    await readAgentReviewPage(env.DB, "transactions", { limit: 1 }),
  );
  await env.DB.prepare("INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES(?,?,?)")
    .bind(crypto.randomUUID(), "2026-10-05", new Date().toISOString())
    .run();
  await expect(
    readAgentReviewPage(env.DB, "transactions", { cursor: again.nextCursor! }),
  ).rejects.toMatchObject({ status: 409 });
});
it("refuses new submissions after stale comparison, while exact retries survive stale metadata", async () => {
  const page = await readAgentReviewPage(env.DB, "transactions", {});
  const reviewed = {
    revision: page.revision,
    inboxRevision: page.inboxRevision,
    checkpointDate: page.checkpointDate,
  };
  await submit([entry], reviewed);
  expect((await submit([entry], reviewed)).alreadyReceived).toBe(1);
  await expect(submit([{ ...entry, id: "new", bankReference: "BANK-2" }], reviewed)).rejects.toMatchObject({
    status: 409,
  });
  const inbox = agentInboxPageSchema.parse(await readAgentReviewPage(env.DB, "inbox", {}));
  expect(inbox.entries).toHaveLength(1);
});
it("includes durable source evidence after an Inbox event is approved", async () => {
  const receipt = await submit([entry]);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  await saveTransaction(
    env.DB,
    { ...original, id: `tx_${receipt.entries[0].inboxId}` },
    "create",
    receipt.entries[0].inboxId,
  );
  const page = agentTransactionPageSchema.parse(await readAgentReviewPage(env.DB, "transactions", {}));
  expect(
    page.transactions.find((tx) => tx.id === `tx_${receipt.entries[0].inboxId}`)?.delivery,
  ).toMatchObject({ source: "gmail:primary", id: entry.id, bankReference: "BANK-1" });
});
it("rejects malformed, cross-tool and mismatched-filter cursors", async () => {
  await expect(readAgentReviewPage(env.DB, "transactions", { cursor: "not-json" })).rejects.toMatchObject({
    status: 400,
  });
  const page = agentTransactionPageSchema.parse(
    await readAgentReviewPage(env.DB, "transactions", { limit: 1 }),
  );
  await expect(readAgentReviewPage(env.DB, "inbox", { cursor: page.nextCursor! })).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    readAgentReviewPage(env.DB, "transactions", { cursor: page.nextCursor!, after: "2026-10-01" }),
  ).rejects.toMatchObject({ status: 409 });
});
