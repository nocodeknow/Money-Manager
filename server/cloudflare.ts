import { createIdentityPolicy, createSessionAccess } from "./auth/access";
import {
  clientIdentity,
  clientSettings,
  saveClient,
  revokeClientSessions,
  createClientInvite,
  redeemClientInvite,
  clientStatements,
} from "./api/client-portal";
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { googleRedirect, INBOX_SCOPE, TRANSACTIONS_READ_SCOPE, CONSENT_PATH } from "./auth/agent-oauth";
import {
  authenticateOAuthAgent,
  deriveOAuthCredentialId,
  verifiedConsent,
} from "./auth/agent-oauth-resource";
import { handleAgentMcp } from "./agent-mcp";
import { Hono, type Context, type MiddlewareHandler } from "hono";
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
import {
  extractSecretFromRequest,
  pruneRawEvents,
  stageRawEvent,
  stageSmsPayload,
  verifySharedSecret,
} from "./api/raw-ingest";
import { ensureGmailWatch, GmailSyncError, syncGmailHistory } from "./api/gmail-sync";
import {
  classifyPendingPage,
  classifyRawEvent,
  listUnattemptedClassifications,
  readClassificationActivity,
} from "./api/live-classification";
import {
  publicClassifierSettings,
  readClassifierConfig,
  saveClassifierSettings,
  testClassifierConnection,
} from "./api/classifier-provider";
import { genericWebhookPayloadSchema } from "../shared/raw-ingest";
import { approvedIdentity, createMoneyManagerAuth, readAuthSettings, type AuthSettings } from "./auth/config";

type Auth = ReturnType<typeof createMoneyManagerAuth>;
type CloudEnvironment = {
  Bindings: CloudflareBindings;
  Variables: {
    auth: Auth;
    authSettings: AuthSettings;
    agentOwner: string;
    access: ReturnType<typeof createSessionAccess>;
  };
};
const cloud = new Hono<CloudEnvironment>();
cloud.use(
  "*",
  secureHeaders({
    referrerPolicy: "no-referrer",
    xFrameOptions: "DENY",
    strictTransportSecurity: "max-age=63072000; includeSubDomains; preload",
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
    },
  }),
);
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
  c.set(
    "auth",
    createMoneyManagerAuth(
      c.env.DB,
      settings,
      usesOAuth,
      async (email, method) => !!(await clientIdentity(c.env.DB, email, method)),
    ),
  );
  const identity = createIdentityPolicy(
    settings,
    async (email, method) => !!(await clientIdentity(c.env.DB, email, method)),
  );
  c.set(
    "access",
    createSessionAccess(c.get("auth"), identity, c.req.raw, (cookie) =>
      c.header("Set-Cookie", cookie, { append: true }),
    ),
  );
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
    if (path === "/oauth2/consent" && !(await c.get("access")("owner")))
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
    const session = await c.get("access")("password-enrollment");
    if (!session) return c.json({ error: "Sign in with an approved account to register." }, 401);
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
    // Refresh the compact session cookie cache after password enrollment.
    await c.get("access")("password-enrollment");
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
  if (path === "/sign-in/email" && response.ok) {
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json; charset=utf-8");
    return new Response(JSON.stringify({ success: true }), {
      status: response.status,
      headers,
    });
  }
  return response;
});

cloud.get("/api/session", async (c) => {
  const session = await c.get("access")("status");
  return c.json({
    mode: "cloud",
    configured: true,
    user: session
      ? {
          name: session.user.name,
          email: session.user.email,
          passwordSet: session.user.passwordSet,
          role: approvedIdentity(c.get("authSettings"), session.user) ? "admin" : "client",
        }
      : null,
  });
});
// Invitation secrets travel in the URL fragment and POST body, never in query strings.
cloud.use("/api/portal/*", bodyLimit({ maxSize: 4096 }));
cloud.post("/api/portal/register", async (c) => {
  if (c.req.header("Content-Type")?.split(";")[0].trim() !== "application/json")
    return c.json({ error: "Send an application/json request." }, 415);
  // Persistent IP rate limiting precedes the expensive password hash.
  // Cloudflare Workers always populates cf-connecting-ip at the edge; fallback covers local tests/non-edge dev.
  const ip = c.req.header("cf-connecting-ip")?.trim() || "unknown";
  const key = `portal:${ip}`;
  const now = Date.now();
  const rate = await c.env.DB.prepare(
    `INSERT INTO auth_rate_limit(id,key,count,lastRequest) VALUES(?,?,1,?)
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN lastRequest < ? THEN 1 ELSE count+1 END,
    lastRequest=CASE WHEN lastRequest < ? THEN excluded.lastRequest ELSE lastRequest END RETURNING count`,
  )
    .bind(crypto.randomUUID(), key, now, now - 60000, now - 60000)
    .first<{ count: number }>();
  if (!rate || rate.count > 5) return c.json({ error: "Too many attempts. Try again in a minute." }, 429);
  const input = z
    .strictObject({ token: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(12).max(128) })
    .parse(await c.req.json());
  await redeemClientInvite(c.env.DB, input.token, input.password, c.get("authSettings").approvedEmails);
  return c.json({ success: true });
});
cloud.get("/api/portal/statements", async (c) => {
  const session = await c.get("access")("portal");
  if (!session) return c.json({ error: "Sign in to view your ledger." }, 401);
  if (approvedIdentity(c.get("authSettings"), session.user))
    return c.json({ error: "Use the admin ledger view." }, 403);
  return c.json({ statements: await clientStatements(c.env.DB, session.user.email) });
});
cloud.use("/api/clients/*", bodyLimit({ maxSize: 16 * 1024 }));
cloud.use("/api/clients", bodyLimit({ maxSize: 16 * 1024 }));
const guardClientAdmin: MiddlewareHandler<CloudEnvironment> = async (c, next) => {
  if (!(await c.get("access")("owner"))) return c.json({ error: "Admin access required." }, 403);
  if (
    ["POST", "PUT"].includes(c.req.method) &&
    c.req.header("Content-Type")?.split(";")[0].trim() !== "application/json"
  )
    return c.json({ error: "Send an application/json request." }, 415);
  await next();
};
cloud.use("/api/clients", guardClientAdmin);
cloud.use("/api/clients/*", guardClientAdmin);
cloud.get("/api/clients", async (c) => c.json(await clientSettings(c.env.DB)));
cloud.post("/api/clients", async (c) => {
  await saveClient(
    c.env.DB,
    crypto.randomUUID(),
    await c.req.json(),
    c.get("authSettings").approvedEmails,
    true,
  );
  return c.json(await clientSettings(c.env.DB), 201);
});
cloud.put("/api/clients/:id", async (c) => {
  await saveClient(
    c.env.DB,
    c.req.param("id"),
    await c.req.json(),
    c.get("authSettings").approvedEmails,
    false,
  );
  return c.json(await clientSettings(c.env.DB));
});
cloud.post("/api/clients/:id/invite", async (c) => {
  const invite = await createClientInvite(c.env.DB, c.req.param("id"));
  return c.json({
    url: `${c.get("authSettings").baseURL}/portal#invite=${invite.token}`,
    expiresAt: invite.expiresAt,
  });
});
cloud.post("/api/clients/:id/sign-out", async (c) => {
  await revokeClientSessions(c.env.DB, c.req.param("id"));
  return c.json({ success: true });
});
cloud.delete("/api/clients/:id", async (c) => {
  const id = c.req.param("id");
  const ownerList = [...c.get("authSettings").approvedEmails];
  const placeholders = ownerList.map(() => "?").join(",");
  await c.env.DB.batch([
    c.env.DB.prepare(
      `DELETE FROM auth_user
       WHERE lower(email) IN (SELECT lower(email) FROM portal_clients WHERE id = ?)
         ${ownerList.length ? `AND lower(email) NOT IN (${placeholders})` : ""}`,
    ).bind(id, ...ownerList),
    c.env.DB.prepare("DELETE FROM portal_clients WHERE id = ?").bind(id),
  ]);
  return c.body(null, 204);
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
  let credential: { credentialId: string; canReadTransactions: boolean };
  try {
    credential = c.req.header("Authorization")?.startsWith("Bearer mmi_")
      ? {
          credentialId: await authenticateAgent(
            db,
            c.req.header("Authorization"),
            c.get("authSettings").approvedEmails,
          ),
          canReadTransactions: true,
        }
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
  return handleAgentMcp(c.req.raw, db, credential.credentialId, credential.canReadTransactions);
});

async function enqueueLiveClassification(env: CloudflareBindings, ids: string[]) {
  if (!ids.length) return;
  try {
    for (let offset = 0; offset < ids.length; offset += 100) {
      await env.CLASSIFICATION_QUEUE.sendBatch(ids.slice(offset, offset + 100).map((body) => ({ body })));
    }
  } catch {
    // The hourly job can enqueue these already-staged alerts again.
    console.error(JSON.stringify({ event: "live_classification_enqueue_failed" }));
  }
}

async function syncAndClassifyGmail(
  c: Context<CloudEnvironment>,
  incoming?: { emailAddress?: string; historyId?: string },
) {
  const db = new D1LedgerDatabase(c.env.DB);
  const pending: string[] = [];
  try {
    return await syncGmailHistory(db, c.env, incoming, fetch, (id) => pending.push(id));
  } catch (error) {
    const message = error instanceof GmailSyncError ? error.message : "Gmail sync failed unexpectedly.";
    console.error(JSON.stringify({ event: "gmail_sync_failed", message }));
    await db
      .prepare(
        `INSERT INTO gmail_watch_state (id, last_error) VALUES (1, ?)
         ON CONFLICT(id) DO UPDATE SET last_error = excluded.last_error`,
      )
      .bind(message)
      .run();
    throw error;
  } finally {
    await enqueueLiveClassification(c.env, pending);
  }
}

cloud.use(
  "/api/ingest/*",
  bodyLimit({
    maxSize: 256 * 1024,
    onError: (c) => c.json({ error: "Ingest payload is too large." }, 413),
  }),
);
cloud.post("/api/ingest/sms", async (c) => {
  if (!c.env.INGEST_WEBHOOK_SECRET) return c.json({ error: "Ingest webhook is not configured." }, 503);
  if (!(await verifySharedSecret(extractSecretFromRequest(c.req.raw), c.env.INGEST_WEBHOOK_SECRET))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const body = await c.req.json();
  const result = await stageSmsPayload(new D1LedgerDatabase(c.env.DB), body);
  if (result.inserted && result.status === "pending") await enqueueLiveClassification(c.env, [result.id]);
  return c.json({ ok: true, ...result }, result.inserted ? 201 : 200);
});
cloud.post("/api/ingest/webhook/:source", async (c) => {
  if (!c.env.INGEST_WEBHOOK_SECRET) return c.json({ error: "Ingest webhook is not configured." }, 503);
  if (!(await verifySharedSecret(extractSecretFromRequest(c.req.raw), c.env.INGEST_WEBHOOK_SECRET))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const rawSource = c.req.param("source").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(rawSource)) {
    return c.json({ error: "Invalid webhook source name." }, 400);
  }
  const payload = genericWebhookPayloadSchema.parse(await c.req.json());
  const externalId = payload.externalId ?? crypto.randomUUID();
  const result = await stageRawEvent(new D1LedgerDatabase(c.env.DB), {
    source: `webhook:${rawSource}`,
    externalId,
    occurredAt: payload.occurredAt ?? null,
    sender: payload.sender ?? null,
    subject: payload.subject ?? null,
    bodyText: payload.text,
    metadata: payload.metadata ?? null,
  });
  if (result.inserted && result.status === "pending") await enqueueLiveClassification(c.env, [result.id]);
  return c.json({ ok: true, ...result }, result.inserted ? 201 : 200);
});
cloud.post("/api/ingest/gmail-pubsub", async (c) => {
  if (!c.env.INGEST_WEBHOOK_SECRET) return c.json({ error: "Ingest webhook is not configured." }, 503);
  if (!(await verifySharedSecret(extractSecretFromRequest(c.req.raw), c.env.INGEST_WEBHOOK_SECRET))) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const envelope = z
    .object({
      message: z.object({
        data: z.string().min(1),
        messageId: z.string().optional(),
      }),
    })
    .parse(await c.req.json());
  let decoded: { emailAddress?: string; historyId?: string | number };
  try {
    decoded = JSON.parse(Buffer.from(envelope.message.data, "base64").toString("utf8"));
  } catch {
    return c.json({ error: "Invalid Pub/Sub message data." }, 400);
  }
  const historyId =
    decoded.historyId !== undefined && decoded.historyId !== null ? String(decoded.historyId) : undefined;
  const result = await syncAndClassifyGmail(c, {
    emailAddress: typeof decoded.emailAddress === "string" ? decoded.emailAddress : undefined,
    historyId,
  });
  return c.json({ ok: true, ...result });
});
cloud.post("/api/ingest/gmail-watch", async (c) => {
  if (!(await c.get("access")("owner")))
    return c.json({ error: "Sign in as owner to manage Gmail sync." }, 401);
  const db = new D1LedgerDatabase(c.env.DB);
  const watch = await ensureGmailWatch(db, c.env, true);
  if (!watch.configured) return c.json({ error: "Gmail Pub/Sub env vars are not configured." }, 503);
  const sync = await syncAndClassifyGmail(c);
  return c.json({ ok: true, watch, sync });
});

cloud.use(
  "/api/agent-import/*",
  bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "Request is too large." }, 413) }),
);
cloud.use("/api/agent-import/*", async (c, next) => {
  const session = await c.get("access")("owner");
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
cloud.get("/api/agent-import/classifier/settings", async (c) =>
  c.json(publicClassifierSettings(await readClassifierConfig(new D1LedgerDatabase(c.env.DB)))),
);
cloud.put("/api/agent-import/classifier/settings", async (c) =>
  c.json(
    await saveClassifierSettings(
      new D1LedgerDatabase(c.env.DB),
      c.get("authSettings").secret,
      await c.req.json(),
    ),
  ),
);
cloud.post("/api/agent-import/classifier/test", async (c) =>
  c.json(
    await testClassifierConnection(
      new D1LedgerDatabase(c.env.DB),
      c.get("authSettings").secret,
      await c.req.json(),
    ),
  ),
);
const activityCursor = z.string().min(1).max(256).optional();
cloud.get("/api/agent-import/classifier/activity", async (c) =>
  c.json(
    await readClassificationActivity(
      new D1LedgerDatabase(c.env.DB),
      z.enum(["pending", "processed"]).default("pending").parse(c.req.query("status")),
      activityCursor.parse(c.req.query("cursor")),
    ),
  ),
);
cloud.post("/api/agent-import/classifier/run", async (c) => {
  const { cursor } = z.strictObject({ cursor: activityCursor }).parse(await c.req.json());
  return c.json(
    await classifyPendingPage(new D1LedgerDatabase(c.env.DB), c.get("authSettings").secret, cursor),
  );
});
cloud.post("/api/agent-import/credentials", async (c) =>
  c.json(
    await createAgentCredential(new D1LedgerDatabase(c.env.DB), await c.req.json(), c.get("agentOwner")),
    201,
  ),
);
cloud.delete("/api/agent-import/credentials/:id", async (c) => {
  const id = c.req.param("id");
  const cred = await c.env.DB.prepare("SELECT owner_email FROM agent_import_credentials WHERE id = ?")
    .bind(id)
    .first<{ owner_email: string }>();
  await revokeAgentCredential(new D1LedgerDatabase(c.env.DB), id);
  if (cred) {
    const user = await c.env.DB.prepare("SELECT id FROM auth_user WHERE lower(email) = ?")
      .bind(cred.owner_email.toLowerCase())
      .first<{ id: string }>();
    if (user) {
      const clients = await c.env.DB.prepare(
        `SELECT DISTINCT clientId FROM oauthConsent WHERE userId = ?
         UNION SELECT DISTINCT clientId FROM oauthRefreshToken WHERE userId = ?
         UNION SELECT DISTINCT clientId FROM oauthAccessToken WHERE userId = ?`,
      )
        .bind(user.id, user.id, user.id)
        .all<{ clientId: string }>();
      const matching = clients.results.filter((row) => deriveOAuthCredentialId(row.clientId, user.id) === id);
      if (matching.length) {
        const statements = matching.flatMap(({ clientId }) => [
          c.env.DB.prepare("DELETE FROM oauthAccessToken WHERE clientId = ? AND userId = ?").bind(
            clientId,
            user.id,
          ),
          c.env.DB.prepare("DELETE FROM oauthRefreshToken WHERE clientId = ? AND userId = ?").bind(
            clientId,
            user.id,
          ),
          c.env.DB.prepare("DELETE FROM oauthConsent WHERE clientId = ? AND userId = ?").bind(
            clientId,
            user.id,
          ),
        ]);
        await c.env.DB.batch(statements);
      }
    }
  }
  return c.body(null, 204);
});

cloud.get("/api/agent/oauth/consent", (c) => c.redirect(`${CONSENT_PATH}${new URL(c.req.url).search}`));
cloud.get("/api/agent/oauth/details", async (c) => {
  if (!(await c.get("access")("owner"))) return c.json({ error: "Sign in to review this connection." }, 401);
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
  const session = await c.get("access")("ledger");
  if (!session) return c.json({ error: "Sign in with an approved Google account." }, 401);
  return api.fetch(c.req.raw, {
    DB: new D1LedgerDatabase(c.env.DB),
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
      scopes_supported: [INBOX_SCOPE, TRANSACTIONS_READ_SCOPE, "offline_access"],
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

export const handleCloudRequest = (request: Request, env: CloudflareBindings, ctx?: ExecutionContext) =>
  cloud.fetch(request, env, ctx);
export default {
  fetch: handleCloudRequest,
  async queue(batch, env) {
    const settings = readAuthSettings(env);
    if (!settings) throw new Error("Sign-in is not configured.");

    const db = new D1LedgerDatabase(env.DB);
    for (const message of batch.messages) {
      const result = await classifyRawEvent(db, settings.secret, message.body, fetch, 90_000);
      if (result === "stale") message.retry({ delaySeconds: 1 });
      else if (result === "busy") message.retry();
      else message.ack();
    }
  },
  async scheduled(_event, env) {
    const db = new D1LedgerDatabase(env.DB);
    try {
      const config = await readClassifierConfig(db);
      if (config.enabled && config.importsEnabled && config.encrypted_key) {
        await enqueueLiveClassification(env, await listUnattemptedClassifications(db));
      }
    } catch {
      console.error(JSON.stringify({ event: "live_classification_recovery_failed" }));
    }
    try {
      await pruneTransactionHistory(db);
      await pruneRawEvents(db, new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString());
      try {
        await ensureGmailWatch(db, env);
      } catch (watchError) {
        console.error(
          JSON.stringify({
            event: "gmail_watch_renew_failed",
            message: watchError instanceof Error ? watchError.message : "Unknown",
          }),
        );
      }
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM auth_session WHERE expiresAt < ?").bind(now),
        env.DB.prepare("DELETE FROM auth_verification WHERE expiresAt < ?").bind(now),
        env.DB.prepare("DELETE FROM auth_rate_limit WHERE lastRequest < ?").bind(
          Date.now() - 24 * 60 * 60 * 1000,
        ),
        env.DB.prepare("DELETE FROM oauthAccessToken WHERE expiresAt < ?").bind(now),
        env.DB.prepare("DELETE FROM oauthRefreshToken WHERE expiresAt < ?").bind(now),
        env.DB.prepare("DELETE FROM oauthClientAssertion WHERE expiresAt < ?").bind(now),
        env.DB.prepare(
          "UPDATE portal_clients SET invite_hash = NULL, invite_expires_at = NULL WHERE invite_expires_at IS NOT NULL AND invite_expires_at < ?",
        ).bind(now),
      ]);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "scheduled_cleanup_failed",
          name: error instanceof Error ? error.name : "Unknown",
        }),
      );
      throw new Error("Scheduled cleanup failed.");
    }
  },
} satisfies ExportedHandler<CloudflareBindings, string>;
