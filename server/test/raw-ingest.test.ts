import { beforeEach, expect, it, vi } from "vitest";
import { env } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import {
  ackRawEvents,
  listRawEvents,
  pruneRawEvents,
  stageRawEvent,
  stageSmsPayload,
} from "../api/raw-ingest";
import { ensureGmailWatch, syncGmailHistory } from "../api/gmail-sync";

beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("stages SMS payloads idempotently, paginates pending events, acks them, and prunes old acked rows", async () => {
  const first = await stageSmsPayload(env.DB, {
    from: "HDFCBK",
    message: "Rs. 250.00 debited from A/C XX1234 at Swiggy",
    timestamp: 1796270000,
    sim: 1,
  });
  expect(first.inserted).toBe(true);

  const duplicate = await stageSmsPayload(env.DB, {
    from: "HDFCBK",
    message: "Rs. 250.00 debited from A/C XX1234 at Swiggy",
    timestamp: 1796270000,
    sim: 1,
  });
  expect(duplicate.inserted).toBe(false);
  expect(duplicate.id).toBe(first.id);

  const second = await stageRawEvent(env.DB, {
    source: "webhook:upi",
    externalId: "upi-evt-1",
    bodyText: "Paid Rs. 99 to Coffee",
  });
  expect(second.inserted).toBe(true);

  const page1 = await listRawEvents(env.DB, { limit: 1 });
  expect(page1.events).toHaveLength(1);
  expect(page1.nextCursor).toBeTruthy();

  const page2 = await listRawEvents(env.DB, { limit: 1, cursor: page1.nextCursor! });
  expect(page2.events).toHaveLength(1);
  expect(page2.nextCursor).toBeNull();

  const smsOnly = await listRawEvents(env.DB, { source: "sms" });
  expect(smsOnly.events).toHaveLength(1);
  expect(smsOnly.events[0].sender).toBe("HDFCBK");

  const ack = await ackRawEvents(env.DB, {
    items: [
      { id: first.id, status: "processed", inboxIds: ["inbox-1"] },
      { id: "non-existent", status: "ignored" },
    ],
  });
  expect(ack).toEqual({ updated: 1, missingIds: ["non-existent"] });

  const pendingAfter = await listRawEvents(env.DB, { status: "pending" });
  expect(pendingAfter.events.map((e) => e.id)).toEqual([second.id]);

  const futureCutoff = new Date(Date.now() + 60_000).toISOString();
  expect(await pruneRawEvents(env.DB, futureCutoff)).toBe(1);
  expect((await listRawEvents(env.DB, { status: "processed" })).events).toHaveLength(0);
  expect((await listRawEvents(env.DB, { status: "pending" })).events).toHaveLength(1);
});

it("renews Gmail watch and syncs new messages from history.list into raw_ingest_events", async () => {
  const gmailEnv = {
    GOOGLE_CLIENT_ID: "cid",
    GOOGLE_CLIENT_SECRET: "csec",
    GMAIL_REFRESH_TOKEN: "rtok",
    GMAIL_WATCH_TOPIC: "projects/demo/topics/gmail-trx",
    GMAIL_WATCH_LABEL_ID: "Label_Trx",
  };
  const bodyB64 = Buffer.from("INR 450.00 spent on HDFC Card at Amazon", "utf8").toString("base64url");

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "acc-1" }), { status: 200 });
    }
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/watch") {
      return new Response(
        JSON.stringify({ historyId: "1000", expiration: String(Date.now() + 7 * 86400_000) }),
        { status: 200 },
      );
    }
    if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/history")) {
      return new Response(
        JSON.stringify({
          historyId: "1005",
          history: [{ messagesAdded: [{ message: { id: "msg-abc", labelIds: ["Label_Trx"] } }] }],
        }),
        { status: 200 },
      );
    }
    if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/msg-abc")) {
      return new Response(
        JSON.stringify({
          id: "msg-abc",
          threadId: "thr-1",
          historyId: "1005",
          labelIds: ["Label_Trx"],
          internalDate: "1796270000000",
          payload: {
            mimeType: "text/plain",
            headers: [
              { name: "From", value: "alerts@hdfcbank.net" },
              { name: "Subject", value: "Transaction Alert" },
            ],
            body: { data: bodyB64 },
          },
        }),
        { status: 200 },
      );
    }
    return new Response("Not found", { status: 404 });
  }) as unknown as typeof fetch;

  const watch = await ensureGmailWatch(env.DB, gmailEnv, false, fetchMock);
  expect(watch.configured).toBe(true);
  expect(watch.renewed).toBe(true);
  expect(watch.historyId).toBe("1000");

  // Second call within renewal window should not renew.
  const watchCached = await ensureGmailWatch(env.DB, gmailEnv, false, fetchMock);
  expect(watchCached.renewed).toBe(false);

  const synced = await syncGmailHistory(
    env.DB,
    gmailEnv,
    { emailAddress: "user@gmail.com", historyId: "1005" },
    fetchMock,
  );
  expect(synced).toEqual({ staged: 1, skipped: 0, historyId: "1005" });

  const pending = await listRawEvents(env.DB, { source: "gmail" });
  expect(pending.events).toHaveLength(1);
  expect(pending.events[0]).toMatchObject({
    externalId: "msg-abc",
    sender: "alerts@hdfcbank.net",
    subject: "Transaction Alert",
    bodyText: "INR 450.00 spent on HDFC Card at Amazon",
  });
});
