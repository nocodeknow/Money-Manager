import { z } from "zod/v4";

export interface HermesWebhookEnv {
  HERMES_WEBHOOK_URL?: string;
  HERMES_WEBHOOK_SECRET?: string;
}

export interface HermesPendingPayload {
  source: string;
  eventId?: string | null;
  pendingCount?: number;
}

const hermesUrlSchema = z.url();

/** Compute a Generic V2 HMAC-SHA256 hex signature over `<timestamp>.<body>` for Hermes webhooks. */
export async function signHermesWebhookPayload(
  secret: string,
  timestamp: string,
  body: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Send a lightweight, HMAC-signed wake-up signal to Hermes when pending raw events exist.
 * Never embeds financial payloads and never throws back into the ingest response.
 */
export async function notifyHermesPending(
  env: HermesWebhookEnv,
  payload: HermesPendingPayload,
): Promise<{ sent: boolean; status?: number }> {
  const url = env.HERMES_WEBHOOK_URL?.trim();
  const secret = env.HERMES_WEBHOOK_SECRET?.trim();
  if (!url || !secret) return { sent: false };

  const parsedUrl = hermesUrlSchema.safeParse(url);
  if (!parsedUrl.success) {
    console.error(JSON.stringify({ event: "hermes_webhook_invalid_url" }));
    return { sent: false };
  }

  const body = JSON.stringify({
    event: "raw_ingest.pending",
    source: payload.source,
    eventId: payload.eventId ?? null,
    ...(payload.pendingCount !== undefined ? { pendingCount: payload.pendingCount } : {}),
    triggeredAt: new Date().toISOString(),
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await signHermesWebhookPayload(secret, timestamp, body);

  try {
    const response = await fetch(parsedUrl.data, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Timestamp": timestamp,
        "X-Webhook-Signature-V2": signature,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(JSON.stringify({ event: "hermes_webhook_failed", status: response.status }));
      return { sent: false, status: response.status };
    }
    return { sent: true, status: response.status };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "hermes_webhook_error",
        message: error instanceof Error ? error.message : "Unknown",
      }),
    );
    return { sent: false };
  }
}

/** Dispatch the Hermes wake-up ping via `ctx.waitUntil` when an ExecutionContext is available. */
export function scheduleHermesNotify(
  ctx: { waitUntil(promise: Promise<unknown>): void } | undefined,
  env: HermesWebhookEnv,
  payload: HermesPendingPayload,
): void {
  const task = notifyHermesPending(env, payload);
  if (ctx) {
    ctx.waitUntil(task);
    return;
  }
  void task;
}
