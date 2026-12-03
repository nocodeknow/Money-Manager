import { env } from "cloudflare:workers";
import {
  applyD1Migrations,
  createExecutionContext,
  waitOnExecutionContext,
  type D1Migration,
} from "cloudflare:test";
import { beforeAll, expect, it, vi } from "vitest";
import { classifyRawEvent, readClassificationActivity } from "../../server/api/live-classification";
import { requestClassificationCompletion } from "../../server/api/classifier-provider";
import { stageRawEvent } from "../../server/api/raw-ingest";
import { handleCloudRequest } from "../../server/cloudflare";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { D1LedgerDatabase } from "../../server/db/d1";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession } from "./auth-fixture";

const bindings = {
  ...(env as CloudflareBindings & { TEST_MIGRATIONS: D1Migration[]; TEST_AUTH_MIGRATIONS: D1Migration[] }),
  INGEST_WEBHOOK_SECRET: "test-ingest-secret",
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
  context?: ExecutionContext,
) {
  return handleCloudRequest(
    new Request(`https://money.test${url}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    bindings,
    context,
  );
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

it("classifies new SMS deliveries in waitUntil once and reconciles duplicate references", async () => {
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
      const context = createExecutionContext();
      const response = await request(
        "/api/ingest/sms",
        {
          externalId,
          text: "HDFC debited INR 125.50 at Shop. Ref BANK-REF-1234.",
        },
        "POST",
        { "X-Forwarder-Key": bindings.INGEST_WEBHOOK_SECRET },
        context,
      );
      expect(response.status).toBe(expected);
      await waitOnExecutionContext(context);
    }
    expect(provider).toHaveBeenCalledTimes(2);
    const activity = await readClassificationActivity(db, "processed");
    expect(activity.events).toHaveLength(1);
    expect(activity.events[0].inboxIds).toHaveLength(1);
    expect(activity.lastStatus).toBe("ignored");
    expect(activity.pendingCount).toBe(0);
    const receipts = await bindings.DB.prepare("SELECT count(*) AS n FROM agent_inbox_receipts").first("n");
    expect(receipts).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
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
