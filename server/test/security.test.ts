import { expect, it } from "vitest";
import { env } from "./runtime";
import { createHost } from "../host";
import app from "../index";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { snapshotResponseSchema } from "../../shared/contracts";

it("enforces strict security headers across createHost and local API routes", async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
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

it("loads imported ledgers with existing category IDs containing punctuation", async () => {
  const oldId = "exp_others";
  const legacyId = "exp_others.v1";
  const snapshot = {
    ...fixture,
    categories: fixture.categories.map((category) =>
      category.id === oldId ? { ...category, id: legacyId } : category,
    ),
    transactions: fixture.transactions.map((tx) => ({
      ...tx,
      categoryId: tx.categoryId === oldId ? legacyId : tx.categoryId,
      categoryIds: tx.categoryIds?.map((id) => (id === oldId ? legacyId : id)),
      lines: tx.lines.map((line) => (line.ledgerId === oldId ? { ...line, ledgerId: legacyId } : line)),
    })),
  };
  await bootstrapLocalDatabase(env.DB, snapshot);

  const response = await app.request("http://ledger.local/api/snapshot", {}, env);
  expect(response.status).toBe(200);
  const saved = snapshotResponseSchema.parse(await response.json());
  expect(saved.categories.some((category) => category.id === legacyId)).toBe(true);
  expect(saved.transactions.some((tx) => tx.lines.some((line) => line.ledgerId === legacyId))).toBe(true);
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
