import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { serveStatic } from "@hono/node-server/serve-static";
import { fileURLToPath } from "node:url";
import api, { type AppBindings } from "./index";
export function createHost(
  bindings: AppBindings,
  assets = fileURLToPath(new URL("../dist/", import.meta.url)),
) {
  const app = new Hono();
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
