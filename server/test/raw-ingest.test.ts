import { beforeEach, expect, it, vi } from "vitest";
import { env } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import {
  ackRawEvents,
  classifyIrrelevantRawEvent,
  listRawEvents,
  pruneRawEvents,
  stageRawEvent,
  stageSmsPayload,
} from "../api/raw-ingest";
import { ensureGmailWatch, extractGmailBodyText, syncGmailHistory } from "../api/gmail-sync";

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

it("normalises SMS epoch timestamps and keeps messages whose timestamp is out of range", async () => {
  await stageSmsPayload(env.DB, { from: "A", message: "Rs. 1 debited", timestamp: 1796270000 });
  await stageSmsPayload(env.DB, { from: "B", message: "Rs. 2 debited", timestamp: 1796270000123 });
  const outOfRange = await stageSmsPayload(env.DB, { from: "C", message: "Rs. 3 debited", timestamp: 1e20 });
  expect(outOfRange.inserted).toBe(true);
  const events = (await listRawEvents(env.DB, { source: "sms" })).events;
  const bySender = Object.fromEntries(events.map((event) => [event.sender, event.occurredAt]));
  expect(bySender.A).toBe(new Date(1796270000 * 1000).toISOString());
  expect(bySender.B).toBe(new Date(1796270000123).toISOString());
  expect(bySender.C).toBeNull();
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
  expect(synced).toEqual({
    staged: 1,
    skipped: 0,
    pendingIds: [expect.any(String)],
    historyId: "1005",
  });

  const pending = await listRawEvents(env.DB, { source: "gmail" });
  expect(pending.events).toHaveLength(1);
  expect(pending.events[0]).toMatchObject({
    externalId: "msg-abc",
    sender: "alerts@hdfcbank.net",
    subject: "Transaction Alert",
    bodyText: "INR 450.00 spent on HDFC Card at Amazon",
  });
});

it("auto-ignores irrelevant OTP, declined, notice, promo, delivery, and e-mandate alerts while keeping real transactions", async () => {
  const irrelevantCases = [
    {
      subject: "OTP for Net Banking login",
      bodyText: "One Time Password (OTP) to log into Net Banking for CRN XXXXXX973 is 426853.",
      expected: "otp_or_security_alert",
    },
    {
      subject: "You have successfully logged in to Kotak Net Banking!",
      bodyText: "Dear Customer, You have successfully logged into Kotak Net Banking.",
      expected: "otp_or_security_alert",
    },
    {
      subject: "Card transaction- declined",
      bodyText:
        "The Kotak Bank Debit Card XX6723 transaction of Rs. 2700.00 is declined as you have exceeded the limit.",
      expected: "declined_transaction",
    },
    {
      subject: "Card Transaction declined- Insufficient funds",
      bodyText: "Your transaction at SWIGGY INSTAMART PRI was declined.",
      expected: "declined_transaction",
    },
    {
      subject: "Important Notice: Scheduled Maintenance activity",
      bodyText: "Important Update Scheduled Downtime Dear Customer...",
      expected: "bank_notice_or_advisory",
    },
    {
      subject: "Asked to transfer money to avoid “Digital Arrest”?",
      bodyText: "Beware, it's a scam.",
      expected: "bank_notice_or_advisory",
    },
    {
      subject: "Missed Call from your HDFC Bank Relationship Manager",
      bodyText: "Dear Suganthan M, Your Relationship Manager tried reaching you.",
      expected: "bank_notice_or_advisory",
    },
    {
      subject: "Payment Reminder",
      bodyText: "Hi Suganthan, Your electricity bill payment is due on 14 Dec 2026.",
      expected: "payment_reminder_or_promo",
    },
    {
      subject: "Action Required on your Amazon Pay Wallet account",
      bodyText: "Your Aadhaar OTP based eKYC for Amazon Pay Wallet is due to expire.",
      expected: "payment_reminder_or_promo",
    },
    {
      subject: "Renew your Honda Dio policy at ₹854 per year",
      bodyText: "Amazon Pay - Auto insurance",
      expected: "payment_reminder_or_promo",
    },
    {
      subject: "Book from your order has been delivered",
      bodyText: "Flipkart.com Item Delivered. An item has been delivered.",
      expected: "flipkart_delivery_status",
    },
    {
      subject: "Update on your Flipkart order for Book",
      bodyText: "We are sorry to let you know that the delivery of your order is delayed.",
      expected: "flipkart_delivery_status",
    },
    {
      subject: "View: Account update for your HDFC Bank A/c",
      bodyText: "Greetings from HDFC Bank! Your payment for OpenAILLC is registered for E-mandate.",
      expected: "emandate_registration",
    },
  ];

  for (const c of irrelevantCases) {
    expect(classifyIrrelevantRawEvent(c)).toBe(c.expected);
  }

  const keptCases = [
    {
      subject: "Your Order for JYORESHA Hearing Machine has been successfully placed",
      bodyText: "Flipkart.com Order Placed. Amount Paid Rs. 488",
    },
    {
      subject: "Flipkart Gift Card(s) : Redemption Notification",
      bodyText: "Here are the details of the Gift Cards redeemed during your purchase.",
    },
    {
      subject: "Your payment of ₹ 588.82 to Airtel Postpaid New was successful",
      bodyText: "Your payment to Airtel Postpaid New was Approved. Paid ₹588.82.",
    },
    {
      subject: "UPI Credit Alert: ₹10000.00 received in your Kotak A/c",
      bodyText: "You've received a UPI Credit in your Kotak A/c (XX9963).",
    },
    {
      subject: "You have done a UPI txn. Check details!",
      bodyText: "Rs.50.00 is debited from your account ending 6866. OTP not required.",
    },
  ];

  for (const c of keptCases) {
    expect(classifyIrrelevantRawEvent(c)).toBeNull();
  }

  const ignoredStage = await stageRawEvent(env.DB, {
    source: "gmail",
    externalId: "msg-ignored-1",
    subject: "Payment Reminder",
    bodyText: "Your electricity bill payment is due on 14 Dec 2026.",
  });
  expect(ignoredStage).toMatchObject({
    inserted: true,
    status: "ignored",
    ignoredReason: "payment_reminder_or_promo",
  });

  expect((await listRawEvents(env.DB, { status: "pending" })).events).toHaveLength(0);
  expect((await listRawEvents(env.DB, { status: "ignored" })).events).toHaveLength(1);
});

it("falls back to HTML or snippet when Gmail text/plain is only punctuation or an HTML-only stub", () => {
  const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64url");

  const flipkartDotPlain = extractGmailBodyText(
    {
      mimeType: "multipart/alternative",
      parts: [
        { mimeType: "text/plain", body: { data: b64(".") } },
        {
          mimeType: "text/html",
          body: {
            data: b64(
              "<div><p>Refund of &#8377;&nbsp;488.00 credited to your Gift Card &amp; Wallet.</p></div>",
            ),
          },
        },
      ],
    },
    "Fallback snippet",
  );
  expect(flipkartDotPlain).toBe("Refund of ₹ 488.00 credited to your Gift Card & Wallet.");

  const stubPlain = extractGmailBodyText(
    {
      mimeType: "multipart/alternative",
      parts: [
        { mimeType: "text/plain", body: { data: b64("Please enable HTML to view this email.") } },
        { mimeType: "text/html", body: { data: b64("<p>Credited &#x20b9;1,250 to your account.</p>") } },
      ],
    },
    "Snippet text",
  );
  expect(stubPlain).toBe("Credited ₹1,250 to your account.");

  const dotPlainWithoutHtml = extractGmailBodyText(
    {
      mimeType: "text/plain",
      body: { data: b64("...") },
    },
    "Refund of Rs. 488 credited",
  );
  expect(dotPlainWithoutHtml).toBe("Refund of Rs. 488 credited");

  const normalPlain = extractGmailBodyText(
    {
      mimeType: "multipart/alternative",
      parts: [
        { mimeType: "text/plain", body: { data: b64("Rs. 500 debited from A/C XX1234") } },
        { mimeType: "text/html", body: { data: b64("<p>HTML version with long footer</p>") } },
      ],
    },
    "Snippet",
  );
  expect(normalPlain).toBe("Rs. 500 debited from A/C XX1234");
});
