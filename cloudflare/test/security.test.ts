import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, afterEach, expect, it, vi } from "vitest";
import { handleCloudRequest } from "../../server/cloudflare";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession } from "./auth-fixture";

const bindings = env as CloudflareBindings & {
  TEST_MIGRATIONS: D1Migration[];
  TEST_AUTH_MIGRATIONS: D1Migration[];
};
let ownerCookie = "";

beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  await applyD1Migrations(bindings.DB, bindings.TEST_AUTH_MIGRATIONS, "auth_migrations");
  await bootstrapLocalDatabase(new D1LedgerDatabase(bindings.DB), fixture);
  ownerCookie = (await seedSession(bindings.DB)).cookie;
});

afterEach(() => vi.restoreAllMocks());

const request = (
  path: string,
  cookie = "",
  method = "GET",
  body?: unknown,
  environment = bindings,
  headers: Record<string, string> = {},
) =>
  handleCloudRequest(
    new Request(`https://money.test${path}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(body === undefined ? {} : { "Content-Type": "application/json", Origin: "https://money.test" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    environment,
  );

it("includes cross-origin-resource-policy, x-content-type-options and frame protection headers", async () => {
  const response = await request("/api/session", ownerCookie);
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
});

it("enforces application/json Content-Type on client management routes", async () => {
  const postRes = await handleCloudRequest(
    new Request("https://money.test/api/clients", {
      method: "POST",
      headers: {
        Cookie: ownerCookie,
        Origin: "https://money.test",
        "Content-Type": "text/plain",
      },
      body: JSON.stringify({ name: "Test Client" }),
    }),
    bindings,
  );
  expect(postRes.status).toBe(415);
  expect(await postRes.json()).toEqual({ error: "Send an application/json request." });

  const putRes = await handleCloudRequest(
    new Request(`https://money.test/api/clients/${crypto.randomUUID()}`, {
      method: "PUT",
      headers: {
        Cookie: ownerCookie,
        Origin: "https://money.test",
        "Content-Type": "text/plain",
      },
      body: JSON.stringify({ name: "Test Client" }),
    }),
    bindings,
  );
  expect(putRes.status).toBe(415);
  expect(await putRes.json()).toEqual({ error: "Send an application/json request." });
});

it("strictly validates UUID parameter format on /api/clients/:id routes", async () => {
  const nonUuid = "invalid-client-id-12345";

  const inviteRes = await request(`/api/clients/${nonUuid}/invite`, ownerCookie, "POST", {});
  expect(inviteRes.status).toBe(400);

  const signOutRes = await request(`/api/clients/${nonUuid}/sign-out`, ownerCookie, "POST", {});
  expect(signOutRes.status).toBe(400);

  const deleteRes = await request(`/api/clients/${nonUuid}`, ownerCookie, "DELETE");
  expect(deleteRes.status).toBe(400);
});

it("handles malformed JSON bodies without leaking internal server errors", async () => {
  const response = await handleCloudRequest(
    new Request("https://money.test/api/portal/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://money.test",
      },
      body: "{malformed-json",
    }),
    bindings,
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "Invalid request. Nothing was changed." });
});
