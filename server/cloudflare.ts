import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { googleRedirect, INBOX_SCOPE, CONSENT_PATH } from "./auth/agent-oauth";
import { authenticateOAuthAgent, verifiedConsent } from "./auth/agent-oauth-resource";
import { handleAgentMcp } from "./agent-mcp";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod/v4";
import { safeReturnTo } from "../shared/auth";
import api from "./index";
import { ApiError } from "./api/errors";
import {
  authenticateAgent,
  deliverAgentInbox,
  getAgentSettings,
  setAgentEnabled,
  createAgentCredential,
  revokeAgentCredential,
} from "./api/agent-import";
import { agentSettingsWriteSchema } from "../shared/agent-import";
import { D1LedgerDatabase } from "./db/d1";
import { pruneTransactionHistory } from "./api/history-retention";
import { approvedIdentity, createMoneyManagerAuth, readAuthSettings, type AuthSettings } from "./auth/config";

type Auth = ReturnType<typeof createMoneyManagerAuth>;
type CloudEnvironment = {
  Bindings: CloudflareBindings;
  Variables: { auth: Auth; authSettings: AuthSettings; agentOwner: string };
};
const cloud = new Hono<CloudEnvironment>();
cloud.use("*", secureHeaders({ referrerPolicy: "no-referrer", xFrameOptions: "DENY" }));
cloud.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Vary", "Cookie");
  const settings = readAuthSettings(c.env);
  if (!settings) {
    if (c.req.path === "/api/session") return c.json({ mode: "cloud", configured: false, user: null });
    return c.json({ error: "Sign-in is not configured yet." }, 503);
  }
  // Never infer the trusted auth host from a request or forwarding header.
  if (new URL(c.req.url).origin !== settings.baseURL)
    return c.json({ error: "Use the configured Money Manager address." }, 403);
  if (!["GET", "HEAD"].includes(c.req.method)) {
    const origin = c.req.header("Origin");
    if ((origin && origin !== settings.baseURL) || c.req.header("Sec-Fetch-Site") === "cross-site")
      return c.json({ error: "Cross-origin writes are not allowed." }, 403);
  }
  c.set("authSettings", settings);
  const usesOAuth =
    c.req.path.startsWith("/api/auth/oauth2/") ||
    c.req.path.includes("/.well-known/") ||
    c.req.path === "/api/agent/oauth/details" ||
    (c.req.path === "/api/agent/mcp" && !c.req.header("Authorization")?.startsWith("Bearer mmi_"));
  c.set("auth", createMoneyManagerAuth(c.env.DB, settings, usesOAuth));
  await next();
});
cloud.use("/api/auth/*", bodyLimit({ maxSize: 16 * 1024 }));
cloud.all("/api/auth/*", async (c) => {
  const path = c.req.path.slice("/api/auth".length);
  if (path === "/.well-known/oauth-authorization-server")
    return oauthProviderAuthServerMetadata(c.get("auth"))(c.req.raw);
  if (
    ["/oauth2/authorize", "/oauth2/token", "/oauth2/register", "/oauth2/consent", "/oauth2/revoke"].includes(
      path,
    )
  ) {
    if (path === "/oauth2/register") {
      const body = z
        .object({
          redirect_uris: z.array(z.string().refine(googleRedirect)).min(1).max(6),
          token_endpoint_auth_method: z
            .enum(["none", "client_secret_basic", "client_secret_post"])
            .optional(),
        })
        .safeParse(
          await c.req.raw
            .clone()
            .json()
            .catch(() => null),
        );
      if (!body.success)
        return c.json(
          {
            error: "invalid_client_metadata",
            error_description: "Only documented Gemini HTTPS callbacks are supported.",
          },
          400,
        );
    }
    if (path === "/oauth2/consent" && !(await sessionFor(c, true)))
      return c.json({ error: "Sign in to approve this connection." }, 401);
    return c.get("auth").handler(c.req.raw);
  }
  const method = path === "/callback/google" ? "GET" : "POST";
  if (!["/sign-in/social", "/sign-in/email", "/set-password", "/callback/google", "/sign-out"].includes(path))
    return c.notFound();
  if (c.req.method !== method) return c.json({ error: "Method not allowed." }, 405);
  if (method === "POST" && c.req.header("Content-Type")?.split(";")[0].trim() !== "application/json")
    return c.json({ error: "Send an application/json request." }, 415);
  if (path === "/sign-in/social") {
    // Only the browser Google flow is enabled; no extra scopes, ID-token shortcut or arbitrary callbacks.
    const schema = z.strictObject({
      provider: z.literal("google"),
      callbackURL: z
        .string()
        .refine((value) => safeReturnTo(value) === value)
        .default("/"),
      errorCallbackURL: z.literal("/sign-in").optional(),
    });
    const input = await c.req.raw
      .clone()
      .json()
      .catch(() => null);
    if (!schema.safeParse(input).success) return c.json({ error: "Invalid sign-in request." }, 400);
  }
  if (path === "/set-password") {
    const session = await sessionFor(c, true);
    if (!session) return c.json({ error: "Sign in with Google to register." }, 401);
    if (session.user.passwordSet) return c.json({ error: "An app password has already been created." }, 409);
    const input = z.strictObject({ newPassword: z.string().min(12).max(128) }).safeParse(
      await c.req.raw
        .clone()
        .json()
        .catch(() => null),
    );
    if (!input.success) return c.json({ error: "Use an app password between 12 and 128 characters." }, 400);
    const result = await c
      .get("auth")
      .api.setPassword({ headers: c.req.raw.headers, body: input.data, returnHeaders: true });
    for (const cookie of result.headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
    await sessionFor(c, true);
    return c.json({ success: true });
  }
  if (path === "/sign-in/email") {
    const input = z
      .strictObject({ email: z.string().email().max(254), password: z.string().min(1).max(128) })
      .safeParse(
        await c.req.raw
          .clone()
          .json()
          .catch(() => null),
      );
    if (!input.success) return c.json({ error: "Enter a valid email and app password." }, 400);
  }
  const response = await c.get("auth").handler(c.req.raw);
  // The browser uses HttpOnly cookies; do not expose Better Auth's session token in JSON.
  if (path === "/sign-in/email" && response.ok)
    return new Response(JSON.stringify({ success: true }), {
      status: response.status,
      headers: response.headers,
    });
  return response;
});

async function sessionFor(c: Context<CloudEnvironment>, fresh: boolean) {
  const result = await c.get("auth").api.getSession({
    headers: c.req.raw.headers,
    query: { disableCookieCache: fresh },
    returnHeaders: true,
  });
  // Persist refreshed cookies from server-side session checks.
  for (const cookie of result.headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
  return result.response && approvedIdentity(c.get("authSettings"), result.response.user)
    ? result.response
    : null;
}
cloud.get("/api/session", async (c) => {
  const session = await sessionFor(c, false);
  return c.json({
    mode: "cloud",
    configured: true,
    user: session
      ? { name: session.user.name, email: session.user.email, passwordSet: session.user.passwordSet }
      : null,
  });
});
// Agent credentials are accepted only on dedicated ingestion adapters, never on ledger/browser APIs.
cloud.use(
  "/api/agent/inbox",
  bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => c.json({ error: "Agent batches must be no larger than 64 KiB." }, 413),
  }),
);
cloud.post("/api/agent/inbox", async (c) => {
  const db = new D1LedgerDatabase(c.env.DB);
  const credential = await authenticateAgent(
    db,
    c.req.header("Authorization"),
    c.get("authSettings").approvedEmails,
  );
  if (c.req.header("Content-Type")?.split(";")[0].trim() !== "application/json")
    return c.json({ error: "Send an application/json request." }, 415);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiError(400, "Request body must contain valid JSON. Nothing was imported.");
  }
  return c.json(await deliverAgentInbox(db, credential, body));
});

// Remote Streamable HTTP MCP; the additional 8 KiB accommodates its JSON-RPC envelope.
cloud.use(
  "/api/agent/mcp",
  bodyLimit({ maxSize: 72 * 1024, onError: (c) => c.json({ error: "MCP request is too large." }, 413) }),
);
cloud.all("/api/agent/mcp", async (c) => {
  if (c.req.method !== "POST") {
    c.header("Allow", "POST");
    return c.body(null, 405);
  }
  const db = new D1LedgerDatabase(c.env.DB);
  let credential: string;
  try {
    credential = c.req.header("Authorization")?.startsWith("Bearer mmi_")
      ? await authenticateAgent(db, c.req.header("Authorization"), c.get("authSettings").approvedEmails)
      : await authenticateOAuthAgent(c.req.raw, db, c.get("auth"), c.get("authSettings"));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      c.header(
        "WWW-Authenticate",
        `Bearer resource_metadata="${c.get("authSettings").baseURL}/.well-known/oauth-protected-resource/api/agent/mcp"`,
      );
      return c.json({ error: error.message }, 401);
    }
    throw error;
  }
  return handleAgentMcp(c.req.raw, db, credential);
});

cloud.use(
  "/api/agent-import/*",
  bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: "Request is too large." }, 413) }),
);
cloud.use("/api/agent-import/*", async (c, next) => {
  const session = await sessionFor(c, true);
  if (!session) return c.json({ error: "Sign in to manage agent imports." }, 401);
  if (
    ["POST", "PUT"].includes(c.req.method) &&
    c.req.header("Content-Type")?.split(";")[0].trim() !== "application/json"
  )
    return c.json({ error: "Send an application/json request." }, 415);
  c.set("agentOwner", session.user.email);
  await next();
});
cloud.get("/api/agent-import/settings", async (c) =>
  c.json(await getAgentSettings(new D1LedgerDatabase(c.env.DB))),
);
cloud.put("/api/agent-import/settings", async (c) => {
  const { enabled } = agentSettingsWriteSchema.parse(await c.req.json());
  return c.json(await setAgentEnabled(new D1LedgerDatabase(c.env.DB), enabled));
});
cloud.post("/api/agent-import/credentials", async (c) =>
  c.json(
    await createAgentCredential(new D1LedgerDatabase(c.env.DB), await c.req.json(), c.get("agentOwner")),
    201,
  ),
);
cloud.delete("/api/agent-import/credentials/:id", async (c) => {
  await revokeAgentCredential(new D1LedgerDatabase(c.env.DB), c.req.param("id"));
  return c.body(null, 204);
});

cloud.get(CONSENT_PATH, (c) =>
  c.env.ASSETS.fetch(new Request(`${c.get("authSettings").baseURL}/index.html`)),
);
cloud.get("/api/agent/oauth/details", async (c) => {
  if (!(await sessionFor(c, true))) return c.json({ error: "Sign in to review this connection." }, 401);
  const query = await verifiedConsent(c.req.query("query") ?? "", c.get("auth"));
  const client = await c
    .get("auth")
    .api.getOAuthClientPublic({ headers: c.req.raw.headers, query: { client_id: query.get("client_id")! } });
  return c.json({
    name: client.client_name ?? "Gemini",
    callbackHost: new URL(query.get("redirect_uri")!).hostname,
    scope: query.get("scope"),
  });
});

cloud.all("/api/*", async (c) => {
  // Reads can use a signed cache for 60s. Writes and full exports recheck D1 immediately.
  const fresh = !["GET", "HEAD"].includes(c.req.method) || c.req.path === "/api/backup";
  const session = await sessionFor(c, fresh);
  if (!session) return c.json({ error: "Sign in with an approved Google account." }, 401);
  return api.fetch(c.req.raw, {
    DB: new D1LedgerDatabase(c.env.DB),
    INBOX_SHEET_URL: c.env.INBOX_SHEET_URL,
  });
});
// Public OAuth discovery must be served by the Worker, rather than the SPA fallback.
cloud.get("/.well-known/*", async (c) => {
  const settings = readAuthSettings(c.env);
  if (!settings || new URL(c.req.url).origin !== settings.baseURL)
    return c.json({ error: "Unavailable" }, 503);
  c.header("Cache-Control", "no-store");
  c.header("Access-Control-Allow-Origin", "*");
  if (
    ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/agent/mcp"].includes(
      c.req.path,
    )
  )
    return c.json({
      resource: `${settings.baseURL}/api/agent/mcp`,
      authorization_servers: [`${settings.baseURL}/api/auth`],
      scopes_supported: [INBOX_SCOPE, "offline_access"],
      bearer_methods_supported: ["header"],
    });
  if (
    ["/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/api/auth"].includes(
      c.req.path,
    )
  )
    return oauthProviderAuthServerMetadata(createMoneyManagerAuth(c.env.DB, settings))(c.req.raw);
  return c.notFound();
});

cloud.all("*", (c) => {
  if (!["GET", "HEAD"].includes(c.req.method)) return c.body(null, 405);
  return c.env.ASSETS.fetch(c.req.raw);
});
cloud.onError((error, c) => {
  if (error instanceof ApiError) {
    if (error.status === 401) c.header("WWW-Authenticate", 'Bearer realm="Money Manager agent"');
    if (error.status === 429) c.header("Retry-After", "60");
    return c.json({ error: error.message }, error.status);
  }
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return c.json({ error: "Invalid request. Nothing was changed." }, 400);
  console.error(JSON.stringify({ event: "cloud_request_failed" }));
  return c.json({ error: "Money Manager could not complete this request. Please retry." }, 503, {
    "Cache-Control": "no-store",
  });
});

export const handleCloudRequest = (request: Request, env: CloudflareBindings) => cloud.fetch(request, env);
export default {
  fetch: handleCloudRequest,
  async scheduled(_event, env) {
    try {
      await pruneTransactionHistory(new D1LedgerDatabase(env.DB));
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM auth_session WHERE expiresAt < ?").bind(now),
        env.DB.prepare("DELETE FROM auth_verification WHERE expiresAt < ?").bind(now),
        env.DB.prepare("DELETE FROM auth_rate_limit WHERE lastRequest < ?").bind(
          Date.now() - 24 * 60 * 60 * 1000,
        ),
      ]);
    } catch {
      console.error(JSON.stringify({ event: "history_cleanup_failed" }));
      throw new Error("History cleanup failed.");
    }
  },
} satisfies ExportedHandler<CloudflareBindings>;
