import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleCloudRequest } from "../../server/cloudflare";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { loadSnapshot } from "../../server/db/repository";
import { createAgentCredential, revokeAgentCredential, setAgentEnabled } from "../../server/api/agent-import";
import { parseBackup } from "../../shared/backup";
import { agentReceiptSchema } from "../../shared/agent-import";
import { agentCheckpointSchema, agentInstructionsSchema } from "../../server/api/agent-instructions";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession } from "./auth-fixture";

const bindings = env as CloudflareBindings & {
  TEST_MIGRATIONS: D1Migration[];
  TEST_AUTH_MIGRATIONS: D1Migration[];
};
const db = new D1LedgerDatabase(bindings.DB);
let cookie = "";
let token = "";
let credentialId = "";
const endpoint = "https://money.test/api/agent/mcp";
const input = {
  version: 1,
  source: "gmail:primary",
  reviewed: { revision: 0, inboxRevision: 0, checkpointDate: null as string | null },
  entries: [
    {
      id: "message-1:transaction-1",
      date: "2026-10-03",
      amount: 125.5,
      account: "HDFC",
      direction: "debit",
      narration: "Shop",
    },
  ],
};
function rpc(body: unknown, headers: Record<string, string> = {}) {
  return handleCloudRequest(
    new Request(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    bindings,
  );
}
async function connect() {
  const client = new Client({ name: "gemini-compatible-test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: async (url, init) => handleCloudRequest(new Request(url, init), bindings),
    }),
  );
  return client;
}
beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  await applyD1Migrations(bindings.DB, bindings.TEST_AUTH_MIGRATIONS, "auth_migrations");
  await bootstrapLocalDatabase(db, fixture);
  cookie = (await seedSession(bindings.DB)).cookie;
});
beforeEach(async () => {
  await setAgentEnabled(db, true);
  await db.batch([
    db.prepare("DELETE FROM inbox_entries"),
    db.prepare("DELETE FROM agent_inbox_receipts"),
    db.prepare("DELETE FROM reconciliation_checkpoints"),
  ]);
  const credential = await createAgentCredential(db, { name: "Gemini MCP" }, "owner@example.test");
  token = credential.token;
  credentialId = credential.credential.id;
  input.reviewed = (await db
    .prepare(
      `SELECT revision,
    (SELECT revision FROM inbox_read_state WHERE id=1) AS inboxRevision,
    (SELECT MAX(date) FROM reconciliation_checkpoints WHERE invalidated_at IS NULL) AS checkpointDate
    FROM ledger_state WHERE id=1`,
    )
    .first()) as typeof input.reviewed;
});

it("connects with the official MCP client, discovers scoped tools and delivers duplicate-safe entries", async () => {
  const before = await loadSnapshot(db);
  const client = await connect();
  try {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "how_to_instructions",
      "get_checkpoint",
      "list_transactions",
      "list_inbox",
      "submit_inbox_entries",
      "list_raw_events",
      "ack_raw_events",
      "download_backup",
    ]);
    expect(tools.find((tool) => tool.name === "submit_inbox_entries")?.annotations).toMatchObject({
      readOnlyHint: false,
      idempotentHint: true,
    });
    const first = await client.callTool({ name: "submit_inbox_entries", arguments: input });
    expect(first.isError).not.toBe(true);
    const receipt = agentReceiptSchema.parse(first.structuredContent);
    expect(receipt.imported).toBe(1);
    const retry = await client.callTool({ name: "submit_inbox_entries", arguments: input });
    expect(agentReceiptSchema.parse(retry.structuredContent)).toMatchObject({
      imported: 0,
      alreadyReceived: 1,
      entries: [{ inboxId: receipt.entries[0].inboxId }],
    });
    const httpRetry = await handleCloudRequest(
      new Request("https://money.test/api/agent/inbox", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
      bindings,
    );
    expect(await httpRetry.json()).toMatchObject({ imported: 0, alreadyReceived: 1 });
    expect(await loadSnapshot(db)).toEqual(before);
  } finally {
    await client.close();
  }
});

it("exports the complete Settings backup with a regular agent token", async () => {
  const browser = await handleCloudRequest(
    new Request("https://money.test/api/backup", { headers: { Cookie: cookie } }),
    bindings,
  );
  expect(browser.status).toBe(200);
  const expected = parseBackup(await browser.json());

  const client = await connect();
  try {
    const { tools } = await client.listTools();
    expect(tools.find(({ name }) => name === "download_backup")?.annotations?.readOnlyHint).toBe(true);
    const result = await client.callTool({ name: "download_backup", arguments: {} });
    expect(result.isError).not.toBe(true);
    const [{ resource }] = result.content as { resource: { uri: string; mimeType: string; text: string } }[];
    const actual = parseBackup(JSON.parse(resource.text));
    expect(actual).toEqual({ ...expected, exportedOn: actual.exportedOn, exportedAt: actual.exportedAt });
    expect(actual.data).toEqual(await loadSnapshot(db));
    expect(resource.mimeType).toBe("application/json");
    expect(resource.uri).toBe(`money-manager://backup/money-manager-backup-${actual.exportedOn}.json`);
  } finally {
    await client.close();
  }
});

it("exposes only the latest valid reconciliation date and refreshes the strict cutoff after rollback", async () => {
  const client = await connect();
  const checkpoint = async () => {
    const response = await client.callTool({ name: "get_checkpoint", arguments: {} });
    expect(response.isError).not.toBe(true);
    return agentCheckpointSchema.parse(response.structuredContent);
  };
  const instructions = async () => {
    const response = await client.callTool({ name: "how_to_instructions", arguments: {} });
    expect(response.isError).not.toBe(true);
    return agentInstructionsSchema.parse(response.structuredContent);
  };
  try {
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === "get_checkpoint")?.annotations?.readOnlyHint).toBe(true);
    expect(await checkpoint()).toEqual({ date: null });
    const empty = await instructions();
    expect(empty.checkpointDate).toBeNull();
    expect(empty.instructions).toContain("Ask the owner for a transaction start date");
    for (const date of ["2026-09-30", "2026-10-31", "2026-11-01"]) {
      await db
        .prepare("INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES(?,?,?)")
        .bind(crypto.randomUUID(), date, new Date().toISOString())
        .run();
    }
    await db
      .prepare("UPDATE reconciliation_checkpoints SET invalidated_at=?,invalidated_from=? WHERE date=?")
      .bind(new Date().toISOString(), "2026-11-01", "2026-11-01")
      .run();
    const before = (await db.prepare("SELECT * FROM reconciliation_checkpoints ORDER BY date").all()).results;
    expect(await checkpoint()).toEqual({ date: "2026-10-31" });
    const current = await instructions();
    expect(current.checkpointDate).toBe("2026-10-31");
    expect(current.instructions).toContain("strictly after 2026-10-31");
    expect(current.instructions).toContain("Late alerts on that date or earlier require comparison");
    expect(current.instructions).toContain("Filter by transaction date, not email arrival date");
    expect(current.instructions).toContain("separate mailbox cursor");
    expect(current.instructions).toContain("Recheck get_checkpoint before submitting");
    expect(current.revision).not.toBe(empty.revision);
    expect(
      (await db.prepare("SELECT * FROM reconciliation_checkpoints ORDER BY date").all()).results,
    ).toEqual(before);
    expect(await db.prepare("SELECT count(*) AS n FROM inbox_entries").first("n")).toBe(0);
    await db
      .prepare("UPDATE reconciliation_checkpoints SET invalidated_at=?,invalidated_from=? WHERE date=?")
      .bind(new Date().toISOString(), "2026-10-01", "2026-10-31")
      .run();
    expect(await checkpoint()).toEqual({ date: "2026-09-30" });
    const rolledBack = await instructions();
    expect(rolledBack.checkpointDate).toBe("2026-09-30");
    expect(rolledBack.instructions).toContain("strictly after 2026-09-30");
    expect(rolledBack.revision).not.toBe(current.revision);
  } finally {
    await db.prepare("DELETE FROM reconciliation_checkpoints").run();
    await client.close();
  }
});
it("returns actionable tool errors and rejects extra fields/unknown tools without partial writes", async () => {
  const client = await connect();
  try {
    await client.callTool({ name: "submit_inbox_entries", arguments: input });
    const conflict = await client.callTool({
      name: "submit_inbox_entries",
      arguments: { ...input, entries: [{ ...input.entries[0], amount: 999 }] },
    });
    expect(conflict.isError).toBe(true);
    expect(JSON.stringify(conflict.content)).toContain("409");
    const invalid = await client.callTool({
      name: "submit_inbox_entries",
      arguments: { ...input, extra: "no" },
    });
    expect(invalid.isError).toBe(true);
    const large = {
      ...input,
      entries: Array.from({ length: 100 }, (_, index) => ({
        ...input.entries[0],
        id: `large-${index}`.padEnd(60, "x"),
        narration: "x".repeat(500),
      })),
    };
    expect(new TextEncoder().encode(JSON.stringify(large)).byteLength).toBeGreaterThan(64 * 1024);
    const oversizedArguments = await client.callTool({ name: "submit_inbox_entries", arguments: large });
    expect(oversizedArguments.isError).toBe(true);
    expect(JSON.stringify(oversizedArguments.content)).toContain("64 KiB");
    const unknown = await client.callTool({ name: "approve_transaction", arguments: {} });
    expect(unknown.isError).toBe(true);
    expect(await db.prepare("SELECT count(*) AS n FROM inbox_entries").first("n")).toBe(1);
  } finally {
    await client.close();
  }
});
it("checks credentials on every request and never accepts a browser session as agent authorization", async () => {
  const client = await connect();
  try {
    await revokeAgentCredential(db, credentialId);
    await expect(client.callTool({ name: "submit_inbox_entries", arguments: input })).rejects.toThrow();
    expect((await rpc({}, { Authorization: "", Cookie: cookie })).status).toBe(401);
    expect(
      (
        await handleCloudRequest(
          new Request("https://money.test/api/snapshot", { headers: { Authorization: `Bearer ${token}` } }),
          bindings,
        )
      ).status,
    ).toBe(401);
    expect(await db.prepare("SELECT count(*) AS n FROM inbox_entries").first("n")).toBe(0);
  } finally {
    await client.close();
  }
});
it("preserves canonical-host/origin protections and bounds the MCP envelope", async () => {
  expect((await rpc({}, { Origin: "https://other.test" })).status).toBe(403);
  expect((await rpc({ text: "x".repeat(74 * 1024) })).status).toBe(413);
  expect((await rpc({}, { Accept: "text/plain" })).status).toBe(406);
  expect((await handleCloudRequest(new Request(endpoint), bindings)).status).toBe(405);
  expect(
    (
      await rpc(
        { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
        { Authorization: "Bearer invalid" },
      )
    ).status,
  ).toBe(401);
  await setAgentEnabled(db, false);
  expect((await rpc({})).status).toBe(403);
});

it("returns brief current instructions and refreshes exact active ledger names without exposing ledger data", async () => {
  const client = await connect();
  try {
    const before = await loadSnapshot(db);
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === "how_to_instructions")?.annotations?.readOnlyHint).toBe(true);
    const response = await client.callTool({ name: "how_to_instructions", arguments: {} });
    expect(response.isError).not.toBe(true);
    const result = response.structuredContent as { revision: string; instructions: string };
    expect(result.instructions).toContain('Banks: "HDFC", "Kotak", "IDFC"');
    expect(result.instructions).toContain('Wallets and gift cards: "Gift card"');
    expect(result.instructions).toContain("submit_inbox_entries");
    expect(result.instructions).not.toContain("openingBalance");
    expect(result.instructions).not.toContain("Friends");
    expect(await loadSnapshot(db)).toEqual(before);
    const example = result.instructions
      .split("## Submission format (example only)\n\n")[1]
      .split("\n\n## Footnotes")[0];
    const { agentSubmissionSchema } = await import("../../shared/agent-import");
    expect(agentSubmissionSchema.safeParse(JSON.parse(example)).success).toBe(true);
    expect(await db.prepare("SELECT count(*) AS n FROM inbox_entries").first("n")).toBe(0);
    await db.prepare("UPDATE ledgers SET name = 'Renamed Bank' WHERE id = 'acc_hdfc'").run();
    await db.prepare("UPDATE ledgers SET archived = 1 WHERE id = 'acc_kotak'").run();
    const fresh = (await client.callTool({ name: "how_to_instructions", arguments: {} }))
      .structuredContent as { revision: string; instructions: string };
    expect(fresh.instructions).toContain('"Renamed Bank"');
    expect(fresh.instructions).not.toContain('"Kotak"');
    expect(fresh.revision).not.toBe(result.revision);
  } finally {
    await db.prepare("UPDATE ledgers SET name = 'HDFC' WHERE id = 'acc_hdfc'").run();
    await db.prepare("UPDATE ledgers SET archived = 0 WHERE id = 'acc_kotak'").run();
    await client.close();
  }
});

it("provides paginated read-only ledger and Inbox comparisons and rejects stale submission context", async () => {
  const client = await connect();
  try {
    const tools = (await client.listTools()).tools;
    for (const name of ["list_transactions", "list_inbox"])
      expect(tools.find((tool) => tool.name === name)?.annotations?.readOnlyHint).toBe(true);
    const before = await loadSnapshot(db);
    const first = await client.callTool({ name: "list_transactions", arguments: { limit: 1 } });
    expect(first.isError).not.toBe(true);
    const page = first.structuredContent as {
      transactions: { id: string }[];
      nextCursor: string;
      revision: number;
      inboxRevision: number;
      checkpointDate: string | null;
    };
    expect(page.transactions).toHaveLength(1);
    expect(page.nextCursor).toBeTruthy();
    const inbox = await client.callTool({ name: "list_inbox", arguments: {} });
    expect(inbox.isError).not.toBe(true);
    expect(inbox.structuredContent).toMatchObject({
      revision: page.revision,
      inboxRevision: page.inboxRevision,
      entries: [],
    });
    expect(await loadSnapshot(db)).toEqual(before);
    const { reviewed: _reviewed, ...unreviewed } = input;
    void _reviewed;
    expect((await client.callTool({ name: "submit_inbox_entries", arguments: unreviewed })).isError).toBe(
      true,
    );
    const accepted = await client.callTool({ name: "submit_inbox_entries", arguments: input });
    expect(accepted.isError).not.toBe(true);
    const stale = await client.callTool({
      name: "list_transactions",
      arguments: { cursor: page.nextCursor },
    });
    expect(stale.isError).toBe(true);
    expect(JSON.stringify(stale.content)).toContain("409");
    const fresh = await client.callTool({
      name: "submit_inbox_entries",
      arguments: { ...input, entries: [{ ...input.entries[0], id: "another" }] },
    });
    expect(fresh.isError).toBe(true);
    expect(JSON.stringify(fresh.content)).toContain("409");
    expect((await client.callTool({ name: "edit_transaction", arguments: {} })).isError).toBe(true);
    expect(await loadSnapshot(db)).toEqual(before);
  } finally {
    await client.close();
  }
});
