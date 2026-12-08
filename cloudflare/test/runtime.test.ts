import { env, exports } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { loadSnapshot } from "../../server/db/repository";
import { handleCloudRequest } from "../../server/cloudflare";
import { fixture } from "../../src/test/fixtures/ledger";
import { snapshotResponseSchema } from "../../shared/contracts";
import { checkpointPageSchema } from "../../shared/checkpoints";
import { createBackup, restorePreviewSchema } from "../../shared/backup";
import { z } from "zod/v4";
import { seedSession } from "./auth-fixture";

const bindings = env as CloudflareBindings & {
  TEST_MIGRATIONS: D1Migration[];
  TEST_AUTH_MIGRATIONS: D1Migration[];
  TEST_EXPORT: string[];
  EXPORT_DB: D1Database;
};
const db = new D1LedgerDatabase(bindings.DB);
let cookie = "";
function request(path: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
  return handleCloudRequest(
    new Request(`https://money.test${path}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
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
});

it("imports a full SQLite export into D1 and recognizes the applied migrations", async () => {
  await applyD1Migrations(bindings.EXPORT_DB, [{ name: "fixture.sql", queries: bindings.TEST_EXPORT }]);
  const imported = new D1LedgerDatabase(bindings.EXPORT_DB);
  expect(await loadSnapshot(imported)).toEqual(await loadSnapshot(db));
  expect((await imported.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  // No historic migration is replayed over the imported schema and data.
  await applyD1Migrations(bindings.EXPORT_DB, bindings.TEST_MIGRATIONS);
  expect(await loadSnapshot(imported)).toEqual(await loadSnapshot(db));
});

it("keeps financial paths private, including forged identity headers", async () => {
  for (const path of ["/api", "/api/snapshot", "/api/backup", "/api/inbox", "/api/checkpoints"]) {
    const response = await exports.default.fetch(`https://money.test${path}`, {
      headers: { "Cf-Access-Authenticated-User-Email": "owner@example.test" },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).not.toContain("HDFC");
  }
});

it("loads the complete ledger on D1 without caching financial responses", async () => {
  const response = await request("/api/snapshot");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(snapshotResponseSchema.parse(await response.json())).toEqual(await loadSnapshot(db));
  expect((await request("/api/missing", "GET", undefined, { Accept: "text/html" })).status).toBe(404);
});

it("removes manual import endpoints on D1", async () => {
  expect((await request("/api/import-settings")).status).toBe(404);
  expect((await request("/api/import-settings", "PUT", { enabledMethods: ["google-sheets"] })).status).toBe(
    404,
  );
  expect((await request("/api/inbox/sync", "POST", { version: 1, entries: [] })).status).toBe(404);
  expect(await db.prepare("SELECT count(*) AS n FROM inbox_entries").first("n")).toBe(0);
});

it("rolls back the whole financial batch when a final posting fails", async () => {
  const before = await loadSnapshot(db);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  await bindings.DB.prepare(
    "CREATE TRIGGER reject_cloud_post BEFORE UPDATE OF posted ON transactions WHEN NEW.posted=1 AND NEW.description='Force rollback' BEGIN SELECT RAISE(ABORT,'Test rejection'); END",
  ).run();
  try {
    const { id, date, type, accountId, toAccountId, note, lines } = original;
    const response = await request(`/api/transactions/${id}`, "PUT", {
      id,
      date,
      type,
      accountId,
      toAccountId,
      note,
      lines,
      description: "Force rollback",
    });
    expect(response.status).toBe(500);
    expect(await loadSnapshot(db)).toEqual(before);
    expect(await db.prepare("SELECT count(*) AS n FROM transaction_history").first("n")).toBe(0);
  } finally {
    await bindings.DB.prepare("DROP TRIGGER reject_cloud_post").run();
  }
});

it("records a transaction once across retries and exports a valid backup", async () => {
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  const { date, type, accountId, toAccountId, note, lines } = original;
  const input = {
    id: "tx_cloud_retry",
    date,
    type,
    accountId,
    toAccountId,
    note,
    lines,
    description: "Cloud retry",
  };
  expect((await request("/api/transactions", "POST", input)).status).toBe(201);
  expect((await request("/api/transactions", "POST", input)).status).toBe(200);
  expect(
    await db
      .prepare("SELECT count(*) AS n FROM transaction_history WHERE transaction_id=?")
      .bind(input.id)
      .first("n"),
  ).toBe(1);
  const response = await request("/api/backup");
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Disposition")).toContain("attachment");
  expect(await response.json()).toMatchObject({ currency: "INR", version: 1 });
});

it("enforces checkpoint confirmation and atomically invalidates the checkpoint on D1", async () => {
  const page = checkpointPageSchema.parse(await (await request("/api/checkpoints")).json());
  expect(
    (
      await request("/api/checkpoints", "POST", {
        id: crypto.randomUUID(),
        date: "2026-09-27",
        expectedRevision: page.revision,
      })
    ).status,
  ).toBe(201);
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  const { id, date, type, accountId, toAccountId, note, lines } = original;
  const input = {
    id,
    date,
    type,
    accountId,
    toAccountId,
    note,
    lines,
    description: "Confirmed historical edit",
  };
  const before = await loadSnapshot(db);
  const rejected = await request(`/api/transactions/${id}`, "PUT", input);
  expect(rejected.status).toBe(409);
  expect(await loadSnapshot(db)).toEqual(before);
  const warning = z
    .object({ checkpointWarning: z.object({ token: z.string() }) })
    .parse(await rejected.json());
  expect(
    (
      await request(`/api/transactions/${id}`, "PUT", input, {
        "X-Checkpoint-Confirmation": warning.checkpointWarning.token,
      })
    ).status,
  ).toBe(200);
  const after = checkpointPageSchema.parse(await (await request("/api/checkpoints")).json());
  expect(after.checkpoints.every((checkpoint) => checkpoint.invalidatedAt !== null)).toBe(true);
});

it("previews and restores a ledger on D1 with revision protection and safe retries", async () => {
  const backup = createBackup(fixture);
  const preview = restorePreviewSchema.parse(
    await (await request("/api/backup/preview", "POST", backup)).json(),
  );
  const input = {
    backup,
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
    confirm: "REPLACE",
  };
  expect(
    (await request("/api/backup/restore", "POST", { ...input, expectedRevision: preview.revision + 1 }))
      .status,
  ).toBe(409);
  const response = await request("/api/backup/restore", "POST", input);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toEqual(backup.data);
  expect((await request("/api/backup/restore", "POST", input)).status).toBe(200);
  expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
});

it("keeps checkpoint invalidation and the final restore receipt atomic on D1", async () => {
  const page = checkpointPageSchema.parse(await (await request("/api/checkpoints")).json());
  expect(
    (
      await request("/api/checkpoints", "POST", {
        id: crypto.randomUUID(),
        date: "2026-10-20",
        expectedRevision: page.revision,
      })
    ).status,
  ).toBe(201);
  const backup = createBackup(fixture);
  const preview = restorePreviewSchema.parse(
    await (await request("/api/backup/preview", "POST", backup)).json(),
  );
  const input = {
    backup,
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
    confirm: "REPLACE",
  };
  const warningResponse = await request("/api/backup/restore", "POST", input);
  expect(warningResponse.status).toBe(409);
  const warning = z
    .object({ checkpointWarning: z.object({ token: z.string() }) })
    .parse(await warningResponse.json());
  const headers = { "X-Checkpoint-Confirmation": warning.checkpointWarning.token };
  const before = await loadSnapshot(db);
  const checkpoints = await (await request("/api/checkpoints")).json();
  await bindings.DB.prepare(
    "CREATE TRIGGER fail_cloud_receipt BEFORE UPDATE OF last_restore_id ON ledger_state BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
  ).run();
  try {
    expect((await request("/api/backup/restore", "POST", input, headers)).status).toBe(500);
    expect(await loadSnapshot(db)).toEqual(before);
    expect(await (await request("/api/checkpoints")).json()).toEqual(checkpoints);
  } finally {
    await bindings.DB.prepare("DROP TRIGGER fail_cloud_receipt").run();
  }
  expect((await request("/api/backup/restore", "POST", input, headers)).status).toBe(200);
  expect((await request("/api/backup/restore", "POST", input, headers)).status).toBe(200);
  const finalPage = checkpointPageSchema.parse(await (await request("/api/checkpoints")).json());
  expect(finalPage.checkpoints.every((checkpoint) => checkpoint.invalidatedAt !== null)).toBe(true);
});

it("enforces header-only secrets and IP rate limits on /api/ingest/sms", async () => {
  const secret = "test-ingest-secret-value";
  const envWithIngest = { ...bindings, INGEST_WEBHOOK_SECRET: secret };
  const payload = {
    sender: "AD-HDFCBK",
    body: "Rs 250.00 debited from A/C **1234 via UPI",
    externalId: "sms-rate-test-1",
  };
  const send = (path: string, headers: Record<string, string>) =>
    handleCloudRequest(
      new Request(`https://money.test${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(payload),
      }),
      envWithIngest,
    );

  // Query-string tokens are rejected on /api/ingest/sms (header-only).
  const queryAttempt = await send(`/api/ingest/sms?token=${secret}`, { "cf-connecting-ip": "203.0.113.10" });
  expect(queryAttempt.status).toBe(401);

  // Valid header succeeds.
  const valid = await send("/api/ingest/sms", {
    "X-Forwarder-Key": secret,
    "cf-connecting-ip": "203.0.113.10",
  });
  expect(valid.status).toBe(201);

  // Exceeding 60 requests/minute from the same IP returns 429 with Retry-After.
  await bindings.DB.prepare("INSERT INTO auth_rate_limit(id, key, count, lastRequest) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), "ingest:203.0.113.99", 60, Date.now())
    .run();
  const limited = await send("/api/ingest/sms", {
    "X-Forwarder-Key": secret,
    "cf-connecting-ip": "203.0.113.99",
  });
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
});
