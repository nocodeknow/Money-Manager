import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyHermesPending, scheduleHermesNotify } from "../api/hermes-webhook";

describe("hermes-webhook", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("skips dispatch when HERMES_WEBHOOK_URL or HERMES_WEBHOOK_SECRET is unset", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(await notifyHermesPending({}, { source: "sms", eventId: "evt_1" })).toEqual({ sent: false });
    expect(
      await notifyHermesPending(
        { HERMES_WEBHOOK_URL: "https://hermes.example/webhooks/mm" },
        { source: "sms" },
      ),
    ).toEqual({ sent: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("signs wake-up payloads with Generic V2 HMAC-SHA256 headers and omits alert body text", async () => {
    let capturedUrl = "";
    let capturedTimestamp: string | null = null;
    let capturedSignature: string | null = null;
    let capturedBody = "";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        const headers = new Headers(init?.headers);
        capturedTimestamp = headers.get("x-webhook-timestamp");
        capturedSignature = headers.get("x-webhook-signature-v2");
        capturedBody = String(init?.body ?? "");
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }),
    );

    const secret = "super-secret-hmac-key";
    const result = await notifyHermesPending(
      { HERMES_WEBHOOK_URL: "https://hermes.example/webhooks/money-manager", HERMES_WEBHOOK_SECRET: secret },
      { source: "sms", eventId: "evt_123", pendingCount: 1 },
    );

    expect(result).toEqual({ sent: true, status: 202 });
    expect(capturedUrl).toBe("https://hermes.example/webhooks/money-manager");

    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    expect(parsed.event).toBe("raw_ingest.pending");
    expect(parsed.source).toBe("sms");
    expect(parsed.eventId).toBe("evt_123");
    expect(parsed.pendingCount).toBe(1);
    expect(typeof parsed.triggeredAt).toBe("string");
    expect(parsed).not.toHaveProperty("bodyText");

    expect(capturedTimestamp).toMatch(/^\d+$/);
    const expected = createHmac("sha256", secret)
      .update(`${capturedTimestamp}.${capturedBody}`)
      .digest("hex");
    expect(capturedSignature).toBe(expected);
  });

  it("never throws when Hermes is unreachable or returns an error status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("unavailable", { status: 503 })),
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const nonOk = await notifyHermesPending(
      { HERMES_WEBHOOK_URL: "https://hermes.example/webhooks/mm", HERMES_WEBHOOK_SECRET: "secret" },
      { source: "gmail", pendingCount: 3 },
    );
    expect(nonOk).toEqual({ sent: false, status: 503 });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("connect ECONNREFUSED"))),
    );
    const networkErr = await notifyHermesPending(
      { HERMES_WEBHOOK_URL: "https://hermes.example/webhooks/mm", HERMES_WEBHOOK_SECRET: "secret" },
      { source: "daily_recovery", pendingCount: 2 },
    );
    expect(networkErr).toEqual({ sent: false });
    errorSpy.mockRestore();
  });

  it("registers the wake-up task with ctx.waitUntil when available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok", { status: 200 })),
    );
    const promises: Promise<unknown>[] = [];
    scheduleHermesNotify(
      {
        waitUntil: (promise: Promise<unknown>) => {
          promises.push(promise);
        },
      },
      { HERMES_WEBHOOK_URL: "https://hermes.example/webhooks/mm", HERMES_WEBHOOK_SECRET: "secret" },
      { source: "sms", eventId: "evt_9" },
    );

    expect(promises).toHaveLength(1);
    await Promise.all(promises);
  });
});
