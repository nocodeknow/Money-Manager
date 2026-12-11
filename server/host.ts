import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { serveStatic } from "@hono/node-server/serve-static";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import api, { type AppBindings } from "./index";

/**
 * DNS-rebinding guard for the unauthenticated local host. A hostile page can rebind its own
 * domain to 127.0.0.1, after which the browser treats it as same-origin with this server. Such
 * requests still carry the attacker's domain in `Host`, so only loopback names, IP literals
 * (which cannot be rebound) and explicitly configured names are accepted.
 */
export function isAllowedHostHeader(host: string | undefined, extraHosts: readonly string[] = []) {
  if (!host) return false;
  let hostname: string;
  try {
    hostname = new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  const bare = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (bare === "localhost" || bare.endsWith(".localhost") || isIP(bare) !== 0) return true;
  return extraHosts.some((allowed) => allowed.trim().toLowerCase() === bare);
}

export interface HostOptions {
  /** Extra DNS names (without port) allowed in the Host header, e.g. a LAN hostname. */
  allowedHosts?: readonly string[];
}

export function createHost(
  bindings: AppBindings,
  assets = fileURLToPath(new URL("../dist/", import.meta.url)),
  options: HostOptions = {},
) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    if (!isAllowedHostHeader(c.req.header("Host"), options.allowedHosts))
      return c.text("Unrecognised Host header.", 421, { "Cache-Control": "no-store" });
    await next();
  });
  app.use("*", secureHeaders({ referrerPolicy: "no-referrer", xFrameOptions: "DENY" }));
  app.get("/api/session", (c) => c.json({ mode: "local" }, 200, { "Cache-Control": "no-store" }));
  app.all("/api", (c) => api.fetch(c.req.raw, bindings));
  app.all("/api/*", (c) => api.fetch(c.req.raw, bindings));
  app.use("*", serveStatic({ root: assets }));
  app.get("*", async (c, next) => {
    if (!c.req.header("Accept")?.includes("text/html")) return c.notFound();
    return serveStatic({ path: `${assets}/index.html` })(c, next);
  });
  return app;
}
