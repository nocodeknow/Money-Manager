import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, afterEach, expect, it, vi } from "vitest";
import { handleCloudRequest } from "../../server/cloudflare";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession, responseCookies, testAuthEnvironment } from "./auth-fixture";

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

it("fails closed without credentials, and refuses alternate origins and auth methods", async () => {
  const unset = { ...bindings, BETTER_AUTH_SECRET: "" };
  expect(await (await request("/api/session", ownerCookie, "GET", undefined, unset)).json()).toEqual({
    mode: "cloud",
    configured: false,
    user: null,
  });
  expect((await request("/api/snapshot", ownerCookie, "GET", undefined, unset)).status).toBe(503);
  expect(
    (
      await handleCloudRequest(
        new Request("https://alternate.test/api/snapshot", { headers: { Cookie: ownerCookie } }),
        bindings,
      )
    ).status,
  ).toBe(403);
  for (const path of ["/sign-up/email", "/update-user", "/get-access-token", "/get-session"])
    expect((await request(`/api/auth${path}`, ownerCookie, "POST", {})).status).toBe(404);
  expect((await request("/api/auth/sign-in/social", "", "POST", { provider: "github" })).status).toBe(400);
  expect(
    (
      await request("/api/auth/sign-in/social", "", "POST", {
        provider: "google",
        callbackURL: "//evil.test",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request("/api/auth/sign-in/social", "", "POST", {
        provider: "google",
        idToken: { token: "fake" },
      })
    ).status,
  ).toBe(400);
});

it("rejects expired, unverified, unapproved and forged sessions", async () => {
  const unapproved = await seedSession(bindings.DB, "stranger@example.test");
  const unverified = await seedSession(bindings.DB, "unverified@example.test", false);
  const expired = await seedSession(bindings.DB, "expired@example.test", true, new Date(Date.now() - 60000));
  for (const [cookie, email] of [
    [unapproved.cookie, "owner@example.test"],
    [unverified.cookie, "unverified@example.test"],
    [expired.cookie, "expired@example.test"],
    [ownerCookie + "tampered", "owner@example.test"],
  ]) {
    const response = await request("/api/snapshot", cookie, "GET", undefined, {
      ...bindings,
      AUTH_ALLOWED_EMAILS: email,
    });
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("HDFC");
  }
});

it("uses one joined session lookup, caches reads without Google calls, and rechecks writes", async () => {
  const seeded = await seedSession(bindings.DB, "cache@example.test");
  const queries: string[] = [];
  const tracked = new Proxy(bindings.DB, {
    get(target, key) {
      if (key === "prepare")
        return (sql: string) => {
          queries.push(sql);
          return target.prepare(sql);
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const environment = { ...bindings, DB: tracked, AUTH_ALLOWED_EMAILS: "cache@example.test" };
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No Google calls allowed"));
  const first = await request("/api/session", seeded.cookie, "GET", undefined, environment);
  expect(first.status).toBe(200);
  expect(
    queries.filter((sql) => sql.includes('"auth_session"')),
    JSON.stringify(queries),
  ).toHaveLength(1);
  const cached = responseCookies(first, seeded.cookie);
  expect(cached).toContain("session_data=");
  expect(first.headers.getSetCookie().join(";")).toMatch(/HttpOnly/i);
  expect(first.headers.getSetCookie().join(";")).toMatch(/Secure/i);
  queries.length = 0;
  expect((await request("/api/session", cached, "GET", undefined, environment)).status).toBe(200);
  expect(queries).toHaveLength(0);
  await bindings.DB.prepare("DELETE FROM auth_session WHERE token=?").bind(seeded.token).run();
  // Non-sensitive session status can use the 60-second read cache; ledger reads, writes, and exports immediately reject revoked sessions.
  expect((await request("/api/snapshot", cached, "GET", undefined, environment)).status).toBe(401);
  expect((await request("/api/transaction-history", cached, "GET", undefined, environment)).status).toBe(401);
  expect((await request("/api/transactions", cached, "POST", {}, environment)).status).toBe(401);
  expect((await request("/api/backup", cached, "GET", undefined, environment)).status).toBe(401);
  for (const path of ["/api/inbox", "/api/inbox/pending-raw", "/api/checkpoints"])
    expect((await request(path, cached, "GET", undefined, environment)).status, path).toBe(401);
  expect(
    (
      await request("/api/snapshot", cached, "GET", undefined, {
        ...environment,
        AUTH_ALLOWED_EMAILS: "other@example.test",
      })
    ).status,
  ).toBe(401);
  expect(network).not.toHaveBeenCalled();
});

it("signs out, clears cookies and rejects cross-origin logout", async () => {
  const seeded = await seedSession(bindings.DB, "logout@example.test");
  const environment = { ...bindings, AUTH_ALLOWED_EMAILS: "logout@example.test" };
  expect(
    (
      await request("/api/auth/sign-out", seeded.cookie, "POST", {}, environment, {
        Origin: "https://evil.test",
      })
    ).status,
  ).toBe(403);
  const response = await request("/api/auth/sign-out", seeded.cookie, "POST", {}, environment);
  expect(response.status).toBe(200);
  expect(response.headers.getSetCookie().join(";")).toMatch(/Max-Age=0/i);
  expect((await request("/api/snapshot", seeded.cookie, "GET", undefined, environment)).status).toBe(401);
});

function base64url(value: string | Uint8Array) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
async function googleFlow(email: string, verified: boolean, subject: string) {
  const key = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  if (!("publicKey" in key)) throw new Error("Expected an RSA key pair");
  const jwk = await crypto.subtle.exportKey("jwk", key.publicKey);
  const payload = {
    iss: "https://accounts.google.com",
    aud: testAuthEnvironment.GOOGLE_CLIENT_ID,
    sub: subject,
    email,
    email_verified: verified,
    name: "Google Test Owner",
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  const unsigned = `${base64url(JSON.stringify({ alg: "RS256", kid: "google-test", typ: "JWT" }))}.${base64url(JSON.stringify(payload))}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key.privateKey,
    new TextEncoder().encode(unsigned),
  );
  const token = `${unsigned}.${base64url(new Uint8Array(signature))}`;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json({ keys: [{ ...jwk, kid: "google-test", alg: "RS256", use: "sig" }] });
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({
        access_token: "test-google-access-token",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: token,
      });
    throw new Error("Unexpected external request");
  });
  const oauthEnvironment = {
    ...bindings,
    AUTH_ALLOWED_EMAILS: "owner@example.test,oauthowner@example.test,unverified-google@example.test",
  };
  const start = await request(
    "/api/auth/sign-in/social",
    "",
    "POST",
    { provider: "google", callbackURL: "/reports?period=all", errorCallbackURL: "/sign-in" },
    oauthEnvironment,
  );
  expect(start.status, await start.clone().text()).toBe(200);
  const data = await start.json<{ url: string }>();
  const target = new URL(data.url);
  expect(target.origin).toBe("https://accounts.google.com");
  expect(target.searchParams.get("code_challenge_method")).toBe("S256");
  const cookie = responseCookies(start);
  const callback = `/api/auth/callback/google?code=test-code&state=${encodeURIComponent(target.searchParams.get("state")!)}`;
  const response = await request(callback, cookie, "GET", undefined, oauthEnvironment);
  return { response, callback, cookie: responseCookies(response, cookie) };
}

it("completes Google OAuth for an approved verified identity and encrypts provider tokens", async () => {
  const environment = { ...bindings, AUTH_ALLOWED_EMAILS: "oauthowner@example.test" };
  const { response, cookie, callback } = await googleFlow("oauthowner@example.test", true, "google-owner");
  expect(response.status, await response.clone().text()).toBe(302);
  expect(response.headers.get("Location")).toBe("/reports?period=all");
  expect((await request("/api/snapshot", cookie, "GET", undefined, environment)).status).toBe(200);
  const account = await bindings.DB.prepare("SELECT accessToken FROM auth_account WHERE providerId=?")
    .bind("google")
    .first<{ accessToken: string }>();
  expect(account?.accessToken).toBeTruthy();
  expect(account?.accessToken).not.toContain("test-google-access-token");
  const setupStatus = await (
    await request("/api/session", cookie, "GET", undefined, environment)
  ).json<{ user: { passwordSet: boolean } }>();
  expect(setupStatus.user.passwordSet).toBe(false);
  expect(
    (
      await request(
        "/api/auth/set-password",
        "",
        "POST",
        { newPassword: "Test-only app password 2026!" },
        environment,
      )
    ).status,
  ).toBe(401);
  expect(
    (await request("/api/auth/set-password", cookie, "POST", { newPassword: "short" }, environment)).status,
  ).toBe(400);
  const set = await request(
    "/api/auth/set-password",
    cookie,
    "POST",
    { newPassword: "Test-only app password 2026!" },
    environment,
  );
  expect(set.status, await set.clone().text()).toBe(200);
  const setupCookie = responseCookies(set, cookie);
  const enrolled = await (
    await request("/api/session", setupCookie, "GET", undefined, environment)
  ).json<{ user: { passwordSet: boolean } }>();
  expect(enrolled.user.passwordSet).toBe(true);
  const passwordLogin = await request(
    "/api/auth/sign-in/email",
    "",
    "POST",
    { email: "oauthowner@example.test", password: "Test-only app password 2026!" },
    environment,
  );
  expect(passwordLogin.status, await passwordLogin.clone().text()).toBe(200);
  expect(await passwordLogin.json()).toEqual({ success: true });
  expect(
    (await request("/api/snapshot", responseCookies(passwordLogin), "GET", undefined, environment)).status,
  ).toBe(200);
  expect(
    (
      await request(
        "/api/auth/sign-in/email",
        "",
        "POST",
        { email: "oauthowner@example.test", password: "Wrong app password" },
        environment,
      )
    ).status,
  ).toBe(401);
  const beforeDenied = await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n");
  expect(
    (
      await request(
        "/api/auth/sign-in/email",
        "",
        "POST",
        {
          email: "oauthowner@example.test",
          password: "Test-only app password 2026!",
        },
        { ...environment, AUTH_ALLOWED_EMAILS: "other@example.test" },
      )
    ).status,
  ).toBe(403);
  expect(await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n")).toBe(beforeDenied);
  expect(
    (
      await request(
        "/api/auth/set-password",
        setupCookie,
        "POST",
        { newPassword: "Replacement password 2026!" },
        environment,
      )
    ).status,
  ).toBe(409);
  const sessionCount = await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n");
  const replay = await request(callback, cookie);
  expect(replay.headers.get("Location")).toContain("/sign-in?");
  expect(await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n")).toBe(sessionCount);
});

it("rejects an existing Google account whose fresh provider email is no longer approved", async () => {
  const before = await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n");
  const { response } = await googleFlow("changed@example.test", true, "google-owner");
  expect(response.headers.get("Location")).toContain("/sign-in?error=access_denied");
  expect(await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n")).toBe(before);
});

it.each([
  ["unapproved@example.test", true],
  ["unverified-google@example.test", false],
] as const)("rejects Google identity %s with verified=%s", async (email, verified) => {
  const before = await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n");
  const { response } = await googleFlow(email, verified, "google-rejected");
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toContain("/sign-in?error=access_denied");
  expect(await bindings.DB.prepare("SELECT count(*) AS n FROM auth_session").first("n")).toBe(before);
});

it("rejects callbacks with missing or mismatched state without issuing a session", async () => {
  const response = await request("/api/auth/callback/google?code=test&state=forged");
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toContain("/sign-in?");
  expect(response.headers.getSetCookie().join(";")).not.toContain("session_token=");
});

it("persists Google sign-in rate limiting in D1", async () => {
  const headers = { "CF-Connecting-IP": "192.0.2.20" };
  for (let i = 0; i < 10; i++) {
    const response = await request(
      "/api/auth/sign-in/social",
      "",
      "POST",
      { provider: "google", callbackURL: "/" },
      bindings,
      headers,
    );
    expect(response.status).toBe(200);
  }
  expect(
    (
      await request(
        "/api/auth/sign-in/social",
        "",
        "POST",
        { provider: "google", callbackURL: "/" },
        bindings,
        headers,
      )
    ).status,
  ).toBe(429);
});

it("links invited password clients to the same verified Google identity and honors Google permission", async () => {
  const email = "portal-google@example.test";
  const grant = {
    email,
    name: "Portal Client",
    enabled: true,
    googleEnabled: true,
    passwordEnabled: true,
    ledgerIds: ["per_friends"],
  };
  const created = await request("/api/clients", ownerCookie, "POST", grant);
  expect(created.status).toBe(201);
  const clients = await created.json<{ clients: { id: string; email: string }[] }>();
  const id = clients.clients.find((c) => c.email === email)!.id;
  const invite = await (
    await request(`/api/clients/${id}/invite`, ownerCookie, "POST", {})
  ).json<{ url: string }>();
  expect(
    (
      await request("/api/portal/register", "", "POST", {
        token: invite.url.split("invite=")[1],
        password: "portal-password-12345",
      })
    ).status,
  ).toBe(200);
  const google = await googleFlow(email, true, "portal-google-user");
  expect(google.response.headers.get("Location")).toBe("/reports?period=all");
  const status = await (
    await request("/api/session", google.cookie)
  ).json<{ user: { role: string; email: string } }>();
  expect(status.user).toMatchObject({ role: "client", email });
  expect((await request("/api/portal/statements", google.cookie)).status).toBe(200);
  expect((await request("/api/snapshot", google.cookie)).status).toBe(401);
  const users = await bindings.DB.prepare("SELECT id FROM auth_user WHERE email=?").bind(email).all();
  expect(users.results).toHaveLength(1);
  vi.restoreAllMocks();
  expect(
    (await request(`/api/clients/${id}`, ownerCookie, "PUT", { ...grant, googleEnabled: false })).status,
  ).toBe(200);
  const denied = await googleFlow(email, true, "portal-google-user");
  expect(denied.response.headers.get("Location")).toContain("error=");
  expect((await request("/api/portal/statements", denied.cookie)).status).toBe(401);
});
