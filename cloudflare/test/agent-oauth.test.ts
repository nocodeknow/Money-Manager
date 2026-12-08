import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { handleCloudRequest } from "../../server/cloudflare";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession } from "./auth-fixture";
const bindings = env as CloudflareBindings & {
  TEST_MIGRATIONS: D1Migration[];
  TEST_AUTH_MIGRATIONS: D1Migration[];
};
const db = new D1LedgerDatabase(bindings.DB);
let cookie = "";
const origin = "https://money.test";
const resource = origin + "/api/agent/mcp";
const redirect = "https://oauth-redirect.googleusercontent.com/r/money-manager";
async function request(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  const form = body instanceof URLSearchParams;
  return handleCloudRequest(
    new Request(origin + path, {
      method,
      headers: {
        ...(body === undefined
          ? {}
          : { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: form ? body.toString() : JSON.stringify(body) }),
    }),
    bindings,
  );
}
beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  await applyD1Migrations(bindings.DB, bindings.TEST_AUTH_MIGRATIONS, "auth_migrations");
  await bootstrapLocalDatabase(db, fixture);
  cookie = (await seedSession(bindings.DB)).cookie;
});
it("advertises public discovery and only registers documented Google callbacks", async () => {
  const metadata = await request("/.well-known/oauth-authorization-server/api/auth");
  expect(metadata.status).toBe(200);
  expect(await metadata.json()).toMatchObject({
    registration_endpoint: origin + "/api/auth/oauth2/register",
    response_types_supported: ["code"],
    code_challenge_methods_supported: ["S256"],
  });
  expect(await (await request("/.well-known/oauth-protected-resource/api/agent/mcp")).json()).toMatchObject({
    resource,
    authorization_servers: [origin + "/api/auth"],
  });
  expect(
    (
      await request("/api/auth/oauth2/register", "POST", {
        client_name: "Bad",
        redirect_uris: ["https://attacker.test/callback"],
      })
    ).status,
  ).toBe(400);
  const denied = await request("/api/agent/mcp", "POST", {});
  expect(denied.status).toBe(401);
  expect(denied.headers.get("WWW-Authenticate")).toContain("resource_metadata");
});
it.each([false, true])(
  "runs DCR, consent, PKCE, refresh and scopes with transaction reads=%s",
  async (allowRead) => {
    const scopes = allowRead
      ? "inbox:submit transactions:read offline_access"
      : "inbox:submit offline_access";
    // Model an existing deployment whose resource was seeded before comparison reads existed.
    await bindings.DB.prepare(
      `INSERT INTO oauthResource(id,identifier,name,allowedScopes,accessTokenTtl,policyVersion)
       VALUES(?,?,?,?,?,1) ON CONFLICT(identifier) DO UPDATE SET
       allowedScopes=excluded.allowedScopes,accessTokenTtl=excluded.accessTokenTtl`,
    )
      .bind(
        "legacy-mcp-resource",
        resource,
        "Existing MCP",
        JSON.stringify(["inbox:submit", "offline_access"]),
        1800,
      )
      .run();
    const registration = await request("/api/auth/oauth2/register", "POST", {
      client_name: "Gemini",
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: scopes,
    });
    expect(registration.status, await registration.clone().text()).toBe(201);
    const client = (await registration.json()) as { client_id: string };
    const verifier = "a".repeat(43);
    const query = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: redirect,
      scope: scopes,
      state: "test-state",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource,
    });
    const authorize = await request("/api/auth/oauth2/authorize?" + query, "GET", undefined, {
      Cookie: cookie,
    });
    expect(authorize.status, await authorize.clone().text()).toBe(302);
    const location = new URL(authorize.headers.get("Location")!, origin);
    expect(location.pathname).toBe("/connect/agent");
    const legacy = await request("/api/agent/oauth/consent" + location.search);
    expect(legacy.status).toBe(302);
    const legacyTarget = new URL(legacy.headers.get("Location")!, origin);
    expect(legacyTarget.pathname).toBe("/connect/agent");
    expect(legacyTarget.search).toBe(location.search);
    const details = await request(
      "/api/agent/oauth/details?query=" + encodeURIComponent(location.search.slice(1)),
      "GET",
      undefined,
      { Cookie: cookie },
    );
    expect(details.status, await details.clone().text()).toBe(200);
    const consent = await request(
      "/api/auth/oauth2/consent",
      "POST",
      { accept: true, oauth_query: location.search.slice(1) },
      { Cookie: cookie, Origin: origin },
    );
    expect(consent.status, await consent.clone().text()).toBe(200);
    const callback = new URL(((await consent.json()) as { url: string }).url);
    expect(callback.origin + callback.pathname).toBe(redirect);
    expect(callback.searchParams.get("state")).toBe("test-state");
    const code = callback.searchParams.get("code")!;
    const tokenRequest = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.client_id,
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
      resource,
    });
    const tokenResponse = await request("/api/auth/oauth2/token", "POST", tokenRequest);
    expect(tokenResponse.status, await tokenResponse.clone().text()).toBe(200);
    const tokens = (await tokenResponse.json()) as {
      access_token: string;
      refresh_token: string;
      scope: string;
    };
    expect(tokens.scope.split(" ").sort()).toEqual(scopes.split(" ").sort());
    const policy = await bindings.DB.prepare(
      "SELECT allowedScopes,accessTokenTtl FROM oauthResource WHERE identifier=?",
    )
      .bind(resource)
      .first<{ allowedScopes: string; accessTokenTtl: number }>();
    expect(JSON.parse(policy!.allowedScopes)).toContain("transactions:read");
    expect(policy).toMatchObject({ accessTokenTtl: 1800 });
    expect(tokens.refresh_token).toBeTruthy();
    const refreshed = await request(
      "/api/auth/oauth2/token",
      "POST",
      new URLSearchParams({
        grant_type: "refresh_token",
        client_id: client.client_id,
        refresh_token: tokens.refresh_token,
        resource,
      }),
    );
    expect(refreshed.status, await refreshed.clone().text()).toBe(200);
    const next = (await refreshed.json()) as { access_token: string; refresh_token: string; scope: string };
    expect(next.scope.split(" ").sort()).toEqual(scopes.split(" ").sort());
    const rpc = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "submit_inbox_entries",
        arguments: { version: 1, source: "gmail:primary", entries: [] },
      },
    };
    const call = await request("/api/agent/mcp", "POST", rpc, {
      Authorization: `Bearer ${next.access_token}`,
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    });
    expect(call.status, await call.clone().text()).toBe(200);
    expect(await call.json()).toMatchObject({ result: { structuredContent: { imported: 0 } } });
    const read = await request(
      "/api/agent/mcp",
      "POST",
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_transactions", arguments: { limit: 1 } },
      },
      {
        Authorization: `Bearer ${next.access_token}`,
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-11-25",
      },
    );
    expect(read.status).toBe(200);
    const readResult = (await read.json()) as { result: { isError?: boolean; structuredContent?: unknown } };
    if (allowRead) expect(readResult.result.structuredContent).toHaveProperty("transactions");
    else expect(readResult.result.isError).toBe(true);
    const backup = await request(
      "/api/agent/mcp",
      "POST",
      { ...rpc, params: { name: "download_backup", arguments: {} } },
      {
        Authorization: `Bearer ${next.access_token}`,
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-11-25",
      },
    );
    expect(backup.status).toBe(200);
    const backupResult = (await backup.json()) as { result: { isError?: boolean; content?: unknown[] } };
    if (allowRead)
      expect(backupResult).toMatchObject({
        result: { content: [{ type: "resource", resource: { mimeType: "application/json" } }] },
      });
    else expect(backupResult.result.isError).toBe(true);
    expect(
      (await request("/api/snapshot", "GET", undefined, { Authorization: `Bearer ${next.access_token}` }))
        .status,
    ).toBe(401);
    const credential = await db
      .prepare(
        "SELECT id FROM agent_import_credentials WHERE name='Gemini connection' AND revoked_at IS NULL",
      )
      .first<{ id: string }>();
    expect(credential).toBeTruthy();
    await request(`/api/agent-import/credentials/${credential!.id}`, "DELETE", undefined, { Cookie: cookie });
    expect(
      (
        await request("/api/agent/mcp", "POST", rpc, {
          Authorization: `Bearer ${next.access_token}`,
          Accept: "application/json, text/event-stream",
        })
      ).status,
    ).toBe(401);
    expect((await request("/api/auth/oauth2/token", "POST", tokenRequest)).status).toBe(400);
  },
);

it("rejects tampered consent queries and an incorrect PKCE verifier", async () => {
  const registration = await request("/api/auth/oauth2/register", "POST", {
    client_name: "Gemini PKCE",
    redirect_uris: [redirect],
    token_endpoint_auth_method: "none",
    scope: "inbox:submit offline_access",
  });
  const client = (await registration.json()) as { client_id: string };
  const verifier = "b".repeat(43);
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: redirect,
    scope: "inbox:submit offline_access",
    state: "pkce-test",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource,
  });
  const start = await request("/api/auth/oauth2/authorize?" + query, "GET", undefined, { Cookie: cookie });
  expect(start.status).toBe(302);
  const consentUrl = new URL(start.headers.get("Location")!, origin);
  const signed = consentUrl.search.slice(1);
  const tampered = new URLSearchParams(signed);
  tampered.set("redirect_uri", "https://attacker.test/callback");
  expect(
    (
      await request(
        "/api/agent/oauth/details?query=" + encodeURIComponent(tampered.toString()),
        "GET",
        undefined,
        { Cookie: cookie },
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await request(
        "/api/auth/oauth2/consent",
        "POST",
        { accept: true, oauth_query: signed },
        { Origin: origin },
      )
    ).status,
  ).toBe(401);
  const granted = await request(
    "/api/auth/oauth2/consent",
    "POST",
    { accept: true, oauth_query: signed },
    { Cookie: cookie, Origin: origin },
  );
  expect(granted.status).toBe(200);
  const code = new URL(((await granted.json()) as { url: string }).url).searchParams.get("code")!;
  const rejected = await request(
    "/api/auth/oauth2/token",
    "POST",
    new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.client_id,
      code,
      redirect_uri: redirect,
      code_verifier: "c".repeat(43),
      resource,
    }),
  );
  expect(rejected.status).toBe(400);
  expect(JSON.stringify(await rejected.json())).toContain("invalid_grant");
});
