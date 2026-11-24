import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { secureHeaders } from "hono/secure-headers";
import { fileURLToPath } from "node:url";
import api, { type AppBindings } from "./index";

const defaultAllowedHostnames = new Set(["127.0.0.1", "localhost", "[::1]", "ledger.local"]);

function isAllowedHost(hostHeader: string | undefined, extraAllowed?: string[]): boolean {
  if (!hostHeader) return true;
  const hostname = (
    hostHeader.startsWith("[") ? hostHeader.slice(0, hostHeader.indexOf("]") + 1) : hostHeader.split(":")[0]
  ).toLowerCase();
  if (defaultAllowedHostnames.has(hostname)) return true;
  if (extraAllowed && extraAllowed.some((h) => h.toLowerCase() === hostname)) return true;
  return false;
}

export function createHost(
  bindings: AppBindings,
  assets = fileURLToPath(new URL("../dist/", import.meta.url)),
  allowedHosts?: string[],
) {
  const app = new Hono();
  app.use(
    "*",
    secureHeaders({
      referrerPolicy: "no-referrer",
      xFrameOptions: "DENY",
      xContentTypeOptions: "nosniff",
      crossOriginResourcePolicy: "same-origin",
    }),
  );
  app.use("*", async (c, next) => {
    const host = c.req.header("Host");
    if (host && !isAllowedHost(host, allowedHosts)) {
      return c.json({ error: "Invalid Host header." }, 403);
    }
    await next();
  });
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
