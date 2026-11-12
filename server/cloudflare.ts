import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod/v4";
import { safeReturnTo } from "../shared/auth";
import api from "./index";
import { D1LedgerDatabase } from "./db/d1";
import { pruneTransactionHistory } from "./api/history-retention";
import { approvedIdentity, createMoneyManagerAuth, readAuthSettings, type AuthSettings } from "./auth/config";

type Auth = ReturnType<typeof createMoneyManagerAuth>;
type CloudEnvironment = {
  Bindings: CloudflareBindings;
  Variables: { auth: Auth; authSettings: AuthSettings };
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
  c.set("auth", createMoneyManagerAuth(c.env.DB, settings));
  await next();
});
cloud.use("/api/auth/*", bodyLimit({ maxSize: 16 * 1024 }));
cloud.all("/api/auth/*", async (c) => {
  const path = c.req.path.slice("/api/auth".length);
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
cloud.all("/api/*", async (c) => {
  // Reads can use a signed cache for 60s. Writes and full exports recheck D1 immediately.
  const fresh = !["GET", "HEAD"].includes(c.req.method) || c.req.path === "/api/backup";
  const session = await sessionFor(c, fresh);
  if (!session) return c.json({ error: "Sign in with an approved Google account." }, 401);
  return api.fetch(c.req.raw, {
    DB: new D1LedgerDatabase(c.env.DB),
    INBOX_TRANSPORT: "upload",
    INBOX_SHEET_URL: c.env.INBOX_SHEET_URL,
  });
});
cloud.all("*", (c) => {
  if (!["GET", "HEAD"].includes(c.req.method)) return c.body(null, 405);
  return c.env.ASSETS.fetch(c.req.raw);
});
cloud.onError((_error, c) => {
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
