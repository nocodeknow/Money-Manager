import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import { handleCloudRequest } from "../../server/cloudflare";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { loadSnapshot } from "../../server/db/repository";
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
const input = {
  version: 1,
  source: "gmail:personal",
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
function request(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return handleCloudRequest(
    new Request(`https://money.test${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    bindings,
  );
}
beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  await applyD1Migrations(bindings.DB, bindings.TEST_AUTH_MIGRATIONS, "auth_migrations");
  await bootstrapLocalDatabase(db, fixture);
  cookie = (await seedSession(bindings.DB)).cookie;
  const created = await request(
    "/api/agent-import/credentials",
    "POST",
    { name: "Gemini" },
    { Cookie: cookie },
  );
  expect(created.status).toBe(201);
  const result = (await created.json()) as { token: string; credential: { id: string } };
  token = result.token;
  credentialId = result.credential.id;
});

it("accepts a scheduled agent without browser cookies and returns durable per-entry receipts", async () => {
  const before = await loadSnapshot(db);
  const response = await request("/api/agent/inbox", "POST", input, { Authorization: `Bearer ${token}` });
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const receipt = (await response.json()) as { imported: number; entries: { inboxId: string }[] };
  expect(receipt.imported).toBe(1);
  const retry = await request("/api/agent/inbox", "POST", input, { Authorization: `Bearer ${token}` });
  expect(await retry.json()).toMatchObject({
    imported: 0,
    alreadyReceived: 1,
    entries: [{ inboxId: receipt.entries[0].inboxId, status: "already_received" }],
  });
  expect(await loadSnapshot(db)).toEqual(before);
  expect((await request("/api/inbox", "GET", undefined, { Cookie: cookie })).status).toBe(200);
});

it("limits bearer credentials to ingestion and keeps credential management behind browser sign-in", async () => {
  for (const path of ["/api/snapshot", "/api/backup", "/api/inbox", "/api/agent-import/settings"]) {
    expect((await request(path, "GET", undefined, { Authorization: `Bearer ${token}` })).status).toBe(401);
  }
  expect(
    (
      await request(
        "/api/agent-import/credentials",
        "POST",
        { name: "Malicious" },
        { Authorization: `Bearer ${token}` },
      )
    ).status,
  ).toBe(401);
  expect(
    (await request("/api/inbox", "DELETE", undefined, { Authorization: `Bearer ${token}` })).status,
  ).toBe(401);
  expect((await request("/api/inbox/sync", "POST", input, { Authorization: `Bearer ${token}` })).status).toBe(
    401,
  );
  expect((await request("/api/agent/inbox", "POST", input, { Cookie: cookie })).status).toBe(401);
  const settings = await (
    await request("/api/agent-import/settings", "GET", undefined, { Cookie: cookie })
  ).json();
  expect(JSON.stringify(settings)).not.toContain(token);
  expect(JSON.stringify(settings)).not.toContain("token_hash");
});

it("rejects invalid, oversized, cross-origin and conflicting deliveries without partial writes", async () => {
  const headers = { Authorization: `Bearer ${token}` };
  expect((await request("/api/agent/inbox", "POST", {}, headers)).status).toBe(400);
  expect(
    (
      await request(
        "/api/agent/inbox",
        "POST",
        { ...input, entries: [{ ...input.entries[0], amount: 999 }] },
        headers,
      )
    ).status,
  ).toBe(409);
  expect((await request("/api/agent/inbox", "POST", { text: "x".repeat(65537) }, headers)).status).toBe(413);
  expect(
    (await request("/api/agent/inbox", "POST", input, { ...headers, Origin: "https://other.test" })).status,
  ).toBe(403);
  expect((await request("/api/agent/inbox", "POST", input)).status).toBe(401);
  const malformed = await handleCloudRequest(
    new Request("https://money.test/api/agent/inbox", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: "{",
    }),
    bindings,
  );
  expect(malformed.status).toBe(400);
  expect(await db.prepare("SELECT count(*) AS n FROM inbox_entries").first("n")).toBe(1);
});

it("handles 100-entry batches and conflicting concurrent deliveries on D1", async () => {
  const headers = { Authorization: `Bearer ${token}` };
  const large = {
    ...input,
    source: "gmail:batch",
    entries: Array.from({ length: 100 }, (_, index) => ({
      ...input.entries[0],
      id: `batch-${index}:transaction-1`,
    })),
  };
  const largeResponse = await request("/api/agent/inbox", "POST", large, headers);
  expect(largeResponse.status).toBe(200);
  expect(await largeResponse.json()).toMatchObject({ imported: 100, alreadyReceived: 0 });
  expect(await (await request("/api/agent/inbox", "POST", large, headers)).json()).toMatchObject({
    imported: 0,
    alreadyReceived: 100,
  });
  const race = { ...input, source: "gmail:race" };
  const results = await Promise.all([
    request("/api/agent/inbox", "POST", race, headers),
    request("/api/agent/inbox", "POST", { ...race, entries: [{ ...race.entries[0], amount: 999 }] }, headers),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  expect(
    await db.prepare("SELECT count(*) AS n FROM agent_inbox_receipts WHERE source = 'gmail:race'").first("n"),
  ).toBe(1);
});

it("pauses independently of manual methods and revokes access immediately", async () => {
  const session = { Cookie: cookie };
  expect((await request("/api/agent-import/settings", "PUT", { enabled: false }, session)).status).toBe(200);
  expect(
    (await request("/api/agent/inbox", "POST", input, { Authorization: `Bearer ${token}` })).status,
  ).toBe(403);
  expect(
    (
      (await (await request("/api/import-settings", "GET", undefined, session)).json()) as {
        enabledMethods: string[];
      }
    ).enabledMethods,
  ).toEqual(["local-json"]);
  await request("/api/agent-import/settings", "PUT", { enabled: true }, session);
  expect(
    (await request(`/api/agent-import/credentials/${credentialId}`, "DELETE", undefined, session)).status,
  ).toBe(204);
  expect(
    (await request("/api/agent/inbox", "POST", input, { Authorization: `Bearer ${token}` })).status,
  ).toBe(401);
});
