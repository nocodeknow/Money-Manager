import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { once } from "node:events";
import { createHost, isAllowedHostHeader } from "../host";
import { env } from "./runtime";
import { SqliteDatabase } from "../db/sqlite";
import { migrateDatabase } from "../db/migrate";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { backupDatabase } from "../../scripts/backup-local";
import { loadSnapshot } from "../db/repository";
const directories: string[] = [];
function temporary() {
  const directory = mkdtempSync(join(tmpdir(), "money-manager-"));
  directories.push(directory);
  return directory;
}
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
it("serves the UI, nested SPA routes and API separately over Node HTTP", async () => {
  const assets = temporary();
  writeFileSync(join(assets, "index.html"), "<html>Money Manager</html>");
  writeFileSync(join(assets, "app.js"), "console.log('loaded')");
  const server = serve({ fetch: createHost(env, assets).fetch, hostname: "127.0.0.1", port: 0 });
  try {
    if (!server.listening) await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    const base = `http://127.0.0.1:${address.port}`;
    for (const path of ["/", "/settings?section=backup"]) {
      const response = await fetch(base + path, { headers: { Accept: "text/html" } });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Money Manager");
    }
    expect((await fetch(base + "/app.js")).headers.get("content-type")).toContain("javascript");
    expect((await fetch(base + "/missing.js")).status).toBe(404);
    expect((await fetch(base + "/api/missing", { headers: { Accept: "text/html" } })).status).toBe(404);
    const snapshot = await fetch(base + "/api/snapshot");
    expect(await snapshot.json()).toEqual(await loadSnapshot(env.DB));
    expect(snapshot.headers.get("Cache-Control")).toBe("no-store");
    expect(snapshot.headers.get("X-Frame-Options")).toBe("DENY");
    expect(snapshot.headers.get("Referrer-Policy")).toBe("no-referrer");
    const rejected = await fetch(base + "/api/inbox/sync", {
      method: "POST",
      headers: { Origin: "http://other.local", "Content-Type": "application/json" },
      body: "{}",
    });
    expect(rejected.status).toBe(403);
  } finally {
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
  }
});
it("creates a verified live backup containing committed WAL writes without replacing a backup", async () => {
  const directory = temporary(),
    path = join(directory, "ledger.sqlite"),
    backup = join(directory, "backup.sqlite");
  const source = new SqliteDatabase(path);
  try {
    migrateDatabase(source);
    await bootstrapLocalDatabase(source, fixture);
    await source.prepare("UPDATE ledgers SET name = 'Latest WAL edit' WHERE id = 'acc_hdfc'").run();
    backupDatabase(path, backup);
    const copy = new SqliteDatabase(backup, true);
    try {
      expect(await loadSnapshot(copy)).toEqual(await loadSnapshot(source));
    } finally {
      copy.close();
    }
    expect(() => backupDatabase(path, backup)).toThrow();
  } finally {
    source.close();
  }
});
it("applies migrations once and rejects changed applied migration checksums", async () => {
  const before = await env.DB.prepare("SELECT * FROM schema_migrations ORDER BY name").all();
  migrateDatabase(env.DB);
  expect(await env.DB.prepare("SELECT * FROM schema_migrations ORDER BY name").all()).toEqual(before);
  await env.DB.prepare("UPDATE schema_migrations SET checksum='changed' WHERE name='0000_ledger.sql'").run();
  expect(() => migrateDatabase(env.DB)).toThrow("Applied migration changed");
  expect(await env.DB.prepare("PRAGMA foreign_key_check").all()).toMatchObject({ results: [] });
});

it("transfers a full native database and refuses to overwrite an existing destination", async () => {
  const directory = temporary(),
    sourcePath = join(directory, "source.sqlite"),
    destination = join(directory, "target.sqlite");
  const source = new SqliteDatabase(sourcePath);
  try {
    migrateDatabase(source);
    await bootstrapLocalDatabase(source, fixture);
  } finally {
    source.close();
  }
  const args = ["--import", "tsx", resolve("scripts/import-sqlite.ts"), sourcePath];
  const options = {
    env: { ...process.env, MONEY_MANAGER_DB: destination, MONEY_MANAGER_BACKUPS: join(directory, "backups") },
    encoding: "utf8" as const,
    stdio: "pipe" as const,
  };
  expect(execFileSync(process.execPath, args, options)).toContain('"verified": true');
  const copy = new SqliteDatabase(destination, true),
    original = new SqliteDatabase(sourcePath, true);
  try {
    expect(await loadSnapshot(copy)).toEqual(await loadSnapshot(original));
  } finally {
    copy.close();
    original.close();
  }
  expect(() => execFileSync(process.execPath, args, options)).toThrow();
});

it("rejects DNS-rebinding Host headers but accepts loopback, IP literals and configured names", async () => {
  for (const host of [
    "127.0.0.1:46381",
    "localhost:46382",
    "LOCALHOST",
    "[::1]:46381",
    "192.168.1.20:46381",
    "app.localhost",
  ])
    expect(isAllowedHostHeader(host), host).toBe(true);
  for (const host of [
    undefined,
    "",
    "evil.example",
    "evil.example:46381",
    "127.0.0.1.nip.io",
    "127.0.0.1@evil.example",
  ])
    expect(isAllowedHostHeader(host), String(host)).toBe(false);
  expect(isAllowedHostHeader("laptop.lan:46381", ["laptop.lan"])).toBe(true);

  const app = createHost(env, temporary(), { allowedHosts: ["laptop.lan"] });
  const request = (host: string) => app.request("http://127.0.0.1/api/snapshot", { headers: { Host: host } });
  expect((await request("evil.example")).status).toBe(421);
  expect((await request("127.0.0.1:46381")).status).toBe(200);
  expect((await request("laptop.lan:46381")).status).toBe(200);
});
