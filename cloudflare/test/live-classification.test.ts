import { env } from "cloudflare:workers";
import {
  applyD1Migrations,
  createExecutionContext,
  createMessageBatch,
  createScheduledController,
  getQueueResult,
  type D1Migration,
} from "cloudflare:test";
import { beforeAll, expect, it, vi } from "vitest";
import { classifyRawEvent, readClassificationActivity } from "../../server/api/live-classification";
import { requestClassificationCompletion } from "../../server/api/classifier-provider";
import { stageRawEvent } from "../../server/api/raw-ingest";
import worker, { handleCloudRequest } from "../../server/cloudflare";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { D1LedgerDatabase } from "../../server/db/d1";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession } from "./auth-fixture";

const sendBatch = vi.fn<Queue<string>["sendBatch"]>();
const bindings = {
  ...(env as CloudflareBindings & { TEST_MIGRATIONS: D1Migration[]; TEST_AUTH_MIGRATIONS: D1Migration[] }),
  INGEST_WEBHOOK_SECRET: "test-ingest-secret",
  GMAIL_REFRESH_TOKEN: "test-refresh-token",
  CLASSIFICATION_QUEUE: { sendBatch, send: vi.fn(), metrics: vi.fn() } satisfies Queue<string>,
};
const db = new D1LedgerDatabase(bindings.DB);
const path = "/api/agent-import/classifier";
const providerKey = "provider-test-credential";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const entry = {
  date: today,
  amount: 125.5,
  account: "HDFC",
  direction: "debit",
  narration: "Shop",
  bankReference: "BANK-REF-1234",
};
let cookie: string;

function request(
  url: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  headers: Record<string, string> = {},
) {
  return handleCloudRequest(
    new Request(`https://money.test${url}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    bindings,
  );
}

async function deliver(id: string, attempts = 1) {
  const batch = createMessageBatch("money-manager-classification-local", [
    { id, body: id, timestamp: Date.now(), attempts },
  ]);
  await worker.queue(batch, bindings);
  return getQueueResult(batch, createExecutionContext());
}

function completion(decision: unknown) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(decision) } }] });
}

beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  await applyD1Migrations(bindings.DB, bindings.TEST_AUTH_MIGRATIONS, "auth_migrations");
  await bootstrapLocalDatabase(db, {
    ...fixture,
    transactions: fixture.transactions.map((tx) => (tx.id === "tx_expense" ? { ...tx, date: today } : tx)),
  });
  ({ cookie } = await seedSession(bindings.DB));
});

it("keeps provider settings owner-only and stores a masked, encrypted key", async () => {
  expect((await request(`${path}/settings`)).status).toBe(401);
  const settings = await request(
    `${path}/settings`,
    {
      enabled: true,
      baseUrl: "https://provider.example.com/v1",
      model: "test-model",
      apiKey: providerKey,
    },
    "PUT",
    { Cookie: cookie },
  );
  expect(settings.status).toBe(200);
  expect(await settings.json()).toEqual({
    enabled: true,
    baseUrl: "https://provider.example.com/v1",
    model: "test-model",
    maskedKey: "••••tial",
  });
  const row = await bindings.DB.prepare(
    "SELECT encrypted_key FROM live_classification_settings WHERE id = 1",
  ).first("encrypted_key");
  expect(String(row)).not.toContain(providerKey);
  expect(
    (
      await request(
        `${path}/settings`,
        {
          enabled: true,
          baseUrl: "https://other.example.com/v1",
          model: "test-model",
        },
        "PUT",
        { Cookie: cookie },
      )
    ).status,
  ).toBe(400);
});

it("queues new SMS alerts and reconciles duplicate references on redelivery", async () => {
  sendBatch.mockClear();
  const provider = vi.fn(async (_url: string, init: RequestInit) => {
    expect(init.redirect).toBe("manual");
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${providerKey}` });
    expect(String(init.body)).toContain("Gift card");
    expect(String(init.body)).toContain("Lunch");
    return completion({ decision: "transaction", entry });
  });
  vi.stubGlobal("fetch", provider);
  try {
    for (const [externalId, expected] of [
      ["live-sms", 201],
      ["live-sms", 200],
      ["duplicate-sms", 201],
    ]) {
      const response = await request(
        "/api/ingest/sms",
        {
          externalId,
          text: "HDFC debited INR 125.50 at Shop. Ref BANK-REF-1234.",
        },
        "POST",
        { "X-Forwarder-Key": bindings.INGEST_WEBHOOK_SECRET },
      );
      expect(response.status).toBe(expected);
      if (expected === 201) {
        const { id } = await response.json<{ id: string }>();
        expect(sendBatch).toHaveBeenLastCalledWith([{ body: id }]);
        expect((await deliver(id)).explicitAcks).toEqual([id]);
        expect((await deliver(id, 2)).explicitAcks).toEqual([id]);
      }
    }
    expect(sendBatch).toHaveBeenCalledTimes(2);
    expect(provider).toHaveBeenCalledTimes(2);
    const activity = await readClassificationActivity(db, "processed");
    expect(activity.events).toHaveLength(1);
    expect(activity.events[0].inboxIds).toHaveLength(1);
    expect(activity.lastStatus).toBe("ignored");
    expect(activity.pendingCount).toBe(0);
    const ignored = await request(`${path}/activity?status=ignored`, undefined, "GET", { Cookie: cookie });
    expect(ignored.status).toBe(200);
    expect(await ignored.json()).toMatchObject({
      events: [{ externalId: "duplicate-sms", status: "ignored" }],
    });
    const receipts = await bindings.DB.prepare("SELECT count(*) AS n FROM agent_inbox_receipts").first("n");
    expect(receipts).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("gives manual classification 90 seconds per alert and continues with the next cursor", async () => {
  for (const externalId of ["manual-first", "manual-second"]) {
    await stageRawEvent(db, { source: "sms", externalId, bodyText: "HDFC debited INR 50 at Shop." });
  }
  const provider = vi.fn(async () => completion({ decision: "ignore" }));
  const timeout = vi.spyOn(AbortSignal, "timeout");
  vi.stubGlobal("fetch", provider);
  try {
    const run = (cursor?: string) => request(`${path}/run`, { cursor }, "POST", { Cookie: cookie });
    const first = await run();
    expect(first.status).toBe(200);
    const { nextCursor } = await first.json<{ nextCursor: string }>();
    expect(nextCursor).toBeTruthy();
    expect(provider).toHaveBeenCalledTimes(1);

    const second = await run(nextCursor);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ nextCursor: null });
    expect(provider).toHaveBeenCalledTimes(2);
    expect(timeout.mock.calls.filter(([ms]) => ms === 90_000)).toHaveLength(2);
  } finally {
    timeout.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("queues a burst from one Gmail sync and gives each alert its own provider timeout", async () => {
  sendBatch.mockClear();
  const messageIds = ["gmail-1", "gmail-2", "gmail-3", "gmail-4"];
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const provider = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "gmail-token" });
    if (url.pathname.endsWith("/messages")) {
      return Response.json({ messages: messageIds.map((id) => ({ id })) });
    }
    if (url.hostname === "gmail.googleapis.com") {
      const id = url.pathname.split("/").at(-1)!;
      const amount = 201 + messageIds.indexOf(id);
      return Response.json({
        id,
        payload: {
          mimeType: "text/plain",
          body: { data: Buffer.from(`HDFC debited INR ${amount} at Shop.`).toString("base64url") },
        },
      });
    }
    const context = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    const amount = 201 + messageIds.indexOf(context.alert.externalId);
    expect(context.inbox).toHaveLength(amount - 200);
    return completion({ decision: "transaction", entry: { ...entry, amount, bankReference: undefined } });
  });
  vi.stubGlobal("fetch", provider);
  try {
    const response = await request(
      "/api/ingest/gmail-pubsub",
      { message: { data: Buffer.from(JSON.stringify({ historyId: "1005" })).toString("base64") } },
      "POST",
      { "X-Forwarder-Key": bindings.INGEST_WEBHOOK_SECRET },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ staged: 4 });
    expect(sendBatch).toHaveBeenCalledTimes(1);
    const jobs = sendBatch.mock.calls[0][0];
    expect(jobs).toHaveLength(4);
    expect(provider).toHaveBeenCalledTimes(6); // Gmail auth, listing and message fetches.
    for (const { body: id } of jobs) {
      expect((await deliver(id)).explicitAcks).toEqual([id]);
    }
    expect(timeout.mock.calls.filter(([ms]) => ms === 90_000)).toHaveLength(4);
    const activity = await readClassificationActivity(db, "processed");
    expect(activity.events.filter(({ source }) => source === "gmail")).toHaveLength(4);
  } finally {
    timeout.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("records a Gmail OAuth failure without advancing the history cursor or storing Google's error description", async () => {
  const prior = await bindings.DB.prepare("SELECT history_id, last_synced_at FROM gmail_watch_state").first();
  vi.stubGlobal("fetch", async () =>
    Response.json(
      { error: "invalid_grant", error_description: "Sensitive upstream diagnostics" },
      { status: 400 },
    ),
  );
  try {
    const response = await request(
      "/api/ingest/gmail-pubsub",
      { message: { data: Buffer.from(JSON.stringify({ historyId: "2000" })).toString("base64") } },
      "POST",
      { "X-Forwarder-Key": bindings.INGEST_WEBHOOK_SECRET },
    );
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("invalid_grant");
    expect(
      await bindings.DB.prepare(
        "SELECT history_id, last_synced_at, last_error FROM gmail_watch_state",
      ).first(),
    ).toEqual({ ...prior, last_error: "Gmail OAuth token refresh failed (HTTP 400, invalid_grant)." });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("retries a stale comparison against Inbox changes made while the provider was running", async () => {
  const alert = await stageRawEvent(db, {
    source: "sms",
    externalId: "stale-review",
    bodyText: "HDFC debited INR 32 at Shop.",
  });
  const otherAlert = await stageRawEvent(db, {
    source: "sms",
    externalId: "concurrent-review",
    bodyText: "HDFC debited INR 33 at Shop.",
  });
  const prediction = { decision: "transaction", entry: { ...entry, amount: 32, bankReference: undefined } };
  const provider = vi
    .fn(async (_url: string, init: RequestInit) => {
      const comparison = JSON.parse(JSON.parse(String(init.body)).messages[1].content);
      expect(comparison.inbox).toEqual(expect.arrayContaining([expect.objectContaining({ amount: 33 })]));
      return completion(prediction);
    })
    .mockImplementationOnce(async () => {
      await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, otherAlert.id, async () =>
        completion({ ...prediction, entry: { ...prediction.entry, amount: 33 } }),
      );
      return completion(prediction);
    });
  vi.stubGlobal("fetch", provider);
  try {
    expect((await deliver(alert.id)).retryMessages.map(({ msgId }) => msgId)).toEqual([alert.id]);
    expect((await readClassificationActivity(db, "pending")).lastError).toContain(
      "Ledger or Inbox changed after comparison.",
    );
    expect((await deliver(alert.id, 2)).explicitAcks).toEqual([alert.id]);
    expect(provider).toHaveBeenCalledTimes(2);
    expect((await readClassificationActivity(db, "processed")).events.map(({ id }) => id)).toContain(
      alert.id,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("recovers a staged alert after the initial queue send fails", async () => {
  sendBatch.mockClear();
  sendBatch.mockRejectedValueOnce(new Error("Queue unavailable"));
  const response = await request(
    "/api/ingest/webhook/recovery",
    { text: "HDFC debited INR 19 at Shop.", externalId: "recovery-1" },
    "POST",
    { "X-Forwarder-Key": bindings.INGEST_WEBHOOK_SECRET },
  );
  expect(response.status).toBe(201);
  const { id } = await response.json<{ id: string }>();
  await worker.scheduled(createScheduledController(), { ...bindings, GMAIL_REFRESH_TOKEN: "" });
  expect(sendBatch).toHaveBeenCalledTimes(2);
  expect(sendBatch).toHaveBeenLastCalledWith([{ body: id }]);
});

it("leaves unmatched reconciled alerts pending and respects a pause during classification", async () => {
  await bindings.DB.prepare(
    "INSERT INTO reconciliation_checkpoints(id,date,created_at) VALUES ('test-checkpoint', ?, ?)",
  )
    .bind(today, new Date().toISOString())
    .run();
  const alert = await stageRawEvent(db, {
    source: "webhook:test",
    externalId: "late-alert",
    bodyText: "HDFC debited INR 99.",
  });
  const complete = () =>
    completion({ decision: "transaction", entry: { ...entry, amount: 99, bankReference: undefined } });
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, alert.id, async () => complete());
  const activity = await readClassificationActivity(db, "pending");
  expect(activity.events.map(({ id }) => id)).toContain(alert.id);
  expect(activity.lastStatus).toBe("pending");

  await bindings.DB.prepare("UPDATE reconciliation_checkpoints SET invalidated_at = ?, invalidated_from = ?")
    .bind(new Date().toISOString(), today)
    .run();
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, alert.id, async () => {
    await bindings.DB.prepare("UPDATE agent_import_state SET enabled = 0 WHERE id = 1").run();
    return complete();
  });
  expect((await readClassificationActivity(db, "pending")).events.map(({ id }) => id)).toContain(alert.id);
  const provider = vi.fn(async () => complete());
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, alert.id, provider);
  expect(provider).not.toHaveBeenCalled();
});

it("uses manual redirects and rejects provider redirects", async () => {
  const row = await bindings.DB.prepare(
    "SELECT base_url, model, encrypted_key FROM live_classification_settings WHERE id = 1",
  ).first<{ base_url: string; model: string; encrypted_key: string }>();
  expect(row?.encrypted_key).toBeTruthy();
  await expect(
    requestClassificationCompletion(
      bindings.BETTER_AUTH_SECRET,
      { baseUrl: row!.base_url, model: row!.model, encryptedKey: row!.encrypted_key },
      [{ role: "user", content: "Reply with OK." }],
      async (_url, init) => {
        expect(init?.redirect).toBe("manual");
        expect(JSON.parse(String(init?.body))).toMatchObject({ stream: false });
        return new Response(null, { status: 302, headers: { Location: "https://other.example.com" } });
      },
    ),
  ).rejects.toMatchObject({ status: 502, message: "The AI provider redirected the request." });
});

it("parses SSE streams and surfaces provider error details", async () => {
  const row = await bindings.DB.prepare(
    "SELECT base_url, model, encrypted_key FROM live_classification_settings WHERE id = 1",
  ).first<{ base_url: string; model: string; encrypted_key: string }>();
  const config = { baseUrl: row!.base_url, model: row!.model, encryptedKey: row!.encrypted_key };
  const sse = [
    'data: {"choices":[{"delta":{"role":"assistant"}}]}',
    'data: {"choices":[{"delta":{"content":"OK"}}]}',
    'data: {"choices":[]}',
    "data: [DONE]",
  ].join("\n\n");
  const text = await requestClassificationCompletion(
    bindings.BETTER_AUTH_SECRET,
    config,
    [{ role: "user", content: "Reply with OK." }],
    async () => new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } }),
  );
  expect(text).toBe("OK");

  await expect(
    requestClassificationCompletion(
      bindings.BETTER_AUTH_SECRET,
      config,
      [{ role: "user", content: "Reply with OK." }],
      async () => Response.json({ error: { message: "Model not found" } }, { status: 400 }),
    ),
  ).rejects.toMatchObject({ status: 502, message: "The AI provider returned HTTP 400: Model not found" });

  await expect(
    requestClassificationCompletion(
      bindings.BETTER_AUTH_SECRET,
      config,
      [{ role: "user", content: "Reply with OK." }],
      async () => Response.json({ error: { message: "Upstream unavailable" } }, { status: 200 }),
    ),
  ).rejects.toMatchObject({
    status: 502,
    message: "The AI provider returned an error: Upstream unavailable",
  });
});

it("strips reasoning tags and empty bankReference values when parsing predictions", async () => {
  await bindings.DB.prepare("UPDATE agent_import_state SET enabled = 1 WHERE id = 1").run();
  const alert = await stageRawEvent(db, {
    source: "sms",
    externalId: "think-sms",
    bodyText: "HDFC debited INR 45.00 at Tea Stall.",
  });
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, alert.id, async () =>
    Response.json({
      choices: [
        {
          message: {
            content: `<think>Checking accounts...</think>\n\`\`\`json\n${JSON.stringify({
              decision: "transaction",
              entry: {
                date: today,
                amount: 45,
                account: "HDFC",
                direction: "debit",
                narration: "Tea Stall",
                bankReference: null,
              },
            })}\n\`\`\``,
          },
        },
      ],
    }),
  );
  const processed = await readClassificationActivity(db, "processed");
  expect(processed.events.map(({ id }) => id)).toContain(alert.id);
});

it("tolerates extra keys, stray closing think tags, string amounts, and numeric references", async () => {
  await bindings.DB.prepare("UPDATE agent_import_state SET enabled = 1 WHERE id = 1").run();
  const alert = await stageRawEvent(db, {
    source: "sms",
    externalId: "flexible-json-sms",
    bodyText: "Rs.331.67 credited to HDFC Bank A/c XX6866 (UPI 633457293717)",
  });
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, alert.id, async () =>
    Response.json({
      choices: [
        {
          message: {
            content: `Let me check the ledger first.</think>\nHere is the result:\n\`\`\`json\n${JSON.stringify(
              {
                decision: "Transaction",
                reason: "Clear credit alert",
                entry: {
                  date: today,
                  amount: "331.67",
                  account: "HDFC",
                  direction: "Credit",
                  narration: "UPI credit",
                  bankReference: 633457293717,
                  currency: "INR",
                },
              },
            )}\n\`\`\``,
          },
        },
      ],
    }),
  );
  const processed = await readClassificationActivity(db, "processed");
  expect(processed.events.map(({ id }) => id)).toContain(alert.id);

  const uncertainAlert = await stageRawEvent(db, {
    source: "sms",
    externalId: "uncertain-extra-keys-sms",
    bodyText: "Rs.5000.00 credited to HDFC Bank A/c XX6866",
  });
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, uncertainAlert.id, async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ decision: "uncertain", entry: null, reason: "Before checkpoint" }),
          },
        },
      ],
    }),
  );
  const pending = await readClassificationActivity(db, "pending");
  expect(pending.events.map(({ id }) => id)).toContain(uncertainAlert.id);

  const brokenAlert = await stageRawEvent(db, {
    source: "sms",
    externalId: "broken-json-sms",
    bodyText: "Rs.10.00 debited from HDFC Bank",
  });
  await classifyRawEvent(db, bindings.BETTER_AUTH_SECRET, brokenAlert.id, async () =>
    Response.json({ choices: [{ message: { content: "Sorry, I cannot classify this." } }] }),
  );
  const failed = await readClassificationActivity(db, "pending");
  expect(failed.lastStatus).toBe("error");
  expect(failed.lastError).toBe("The model did not return a valid classification (missing JSON).");
});
