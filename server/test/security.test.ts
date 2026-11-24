import { beforeEach, expect, it } from "vitest";
import { env } from "./runtime";
import { createHost } from "../host";
import app from "../index";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { ledgerId } from "../../shared/contracts";

beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});

it("enforces strict security headers across createHost and local API routes", async () => {
  const host = createHost({ DB: env.DB });
  const sessionRes = await host.request("http://127.0.0.1:46381/api/session", {
    headers: { Host: "127.0.0.1:46381" },
  });
  expect(sessionRes.status).toBe(200);
  expect(sessionRes.headers.get("x-frame-options")).toBe("DENY");
  expect(sessionRes.headers.get("referrer-policy")).toBe("no-referrer");
  expect(sessionRes.headers.get("x-content-type-options")).toBe("nosniff");
  expect(sessionRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");

  const apiRes = await app.request("http://ledger.local/api/snapshot", {}, env);
  expect(apiRes.status).toBe(200);
  expect(apiRes.headers.get("x-frame-options")).toBe("DENY");
  expect(apiRes.headers.get("referrer-policy")).toBe("no-referrer");
  expect(apiRes.headers.get("x-content-type-options")).toBe("nosniff");
  expect(apiRes.headers.get("cache-control")).toBe("no-store");
});

it("protects against DNS rebinding attacks via Host header validation", async () => {
  const host = createHost({ DB: env.DB });

  // Disallowed / attacker hostnames
  const rebindingRes = await host.request("http://127.0.0.1:46381/api/session", {
    headers: { Host: "evil-rebinding-attacker.com" },
  });
  expect(rebindingRes.status).toBe(403);
  expect(await rebindingRes.json()).toEqual({ error: "Invalid Host header." });

  // Allowed localhost / 127.0.0.1
  const localRes = await host.request("http://127.0.0.1:46381/api/session", {
    headers: { Host: "localhost:46381" },
  });
  expect(localRes.status).toBe(200);
});

it("enforces strict input validation on transaction ID format on DELETE", async () => {
  // Reject IDs not starting with tx_
  const invalidRes = await app.request(
    "http://ledger.local/api/transactions/invalid-id-without-prefix",
    { method: "DELETE" },
    env,
  );
  expect(invalidRes.status).toBe(400);

  // Reject malicious traversal/injection strings
  const traversalRes = await app.request(
    "http://ledger.local/api/transactions/../other",
    { method: "DELETE" },
    env,
  );
  expect([400, 404]).toContain(traversalRes.status);
});

it("enforces strict alphanumeric and hyphen/underscore schema on ledgerId", () => {
  expect(ledgerId.safeParse("acc_hdfc").success).toBe(true);
  expect(ledgerId.safeParse("per_alex-123").success).toBe(true);
  expect(ledgerId.safeParse("exp_groceries_food").success).toBe(true);
  expect(ledgerId.safeParse("123e4567-e89b-12d3-a456-426614174000").success).toBe(true);

  // Reject special characters, quotes, traversals, spaces
  expect(ledgerId.safeParse("acc_hdfc' OR '1'='1").success).toBe(false);
  expect(ledgerId.safeParse("acc_hdfc;DROP TABLE ledgers;").success).toBe(false);
  expect(ledgerId.safeParse("acc_../traversal").success).toBe(false);
  expect(ledgerId.safeParse("acc_hdfc<script>").success).toBe(false);
  expect(ledgerId.safeParse("acc hdfc with space").success).toBe(false);
});

it("handles SyntaxError / malformed JSON bodies without leaking internal 500 errors", async () => {
  const malformedRes = await app.request(
    "http://ledger.local/api/transactions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json{",
    },
    env,
  );
  expect(malformedRes.status).toBe(400);
  expect(await malformedRes.json()).toEqual({ error: "Request body must contain valid JSON." });
});

it("enforces application/json Content-Type for DELETE /api/inbox with body", async () => {
  const badContentTypeRes = await app.request(
    "http://ledger.local/api/inbox",
    {
      method: "DELETE",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ ids: [] }),
    },
    env,
  );
  expect(badContentTypeRes.status).toBe(415);
  expect(await badContentTypeRes.json()).toEqual({ error: "Send an application/json request." });
});
