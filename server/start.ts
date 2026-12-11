import { pruneTransactionHistory } from "./api/history-retention";
import { serve } from "@hono/node-server";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { backupDatabase, pruneBackups } from "../scripts/backup-local";
import { networkInterfaces } from "node:os";
import { createHost } from "./host";
import { openLocalDatabase, databasePath } from "../scripts/local-database";
// Fail closed on first install: initialize/import explicitly before serving a ledger.
if (!existsSync(databasePath))
  throw new Error(
    "No ledger database. Run db:migrate:local for a new installation, or import your existing database first.",
  );
const port = Number(process.env.PORT ?? 46381);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.");
const hostname = process.env.HOST ?? "127.0.0.1";
if (!["127.0.0.1", "localhost", "::1"].includes(hostname)) {
  if (process.env.ALLOW_UNAUTHENTICATED_LAN !== "1") {
    throw new Error(
      `Refusing to bind unauthenticated local ledger host to "${hostname}". Set ALLOW_UNAUTHENTICATED_LAN=1 to explicitly allow LAN access.`,
    );
  }
  console.warn(
    `WARNING: Serving unauthenticated local ledger over plain HTTP on "${hostname}". Only use on a trusted private network.`,
  );
}
const { db } = await openLocalDatabase();
await pruneTransactionHistory(db);
const historyTimer = setInterval(
  () => {
    void pruneTransactionHistory(db).catch(() => {
      console.error("Edit log cleanup failed. It will be retried on the next change or cleanup.");
    });
  },
  60 * 60 * 1000,
);
historyTimer.unref();
function scheduledBackup() {
  try {
    const path = backupDatabase();
    pruneBackups(dirname(path));
  } catch {
    console.error("Automatic ledger backup failed. Check your backup directory and disk space.");
  }
}
// Back up at every start and every 24 hours while the host runs; keep 30 snapshots.
scheduledBackup();
const backupTimer = setInterval(scheduledBackup, 24 * 60 * 60 * 1000);
backupTimer.unref();
const allowedHosts = (process.env.ALLOWED_HOSTS ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const app = createHost({ DB: db }, undefined, { allowedHosts });
const server = serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`Money Manager: http://127.0.0.1:${port}`);
  if (hostname === "0.0.0.0")
    for (const interfaces of Object.values(networkInterfaces()))
      for (const address of interfaces ?? [])
        if (address.family === "IPv4" && !address.internal)
          console.log(`Network address: http://${address.address}:${port}`);
});
server.on("error", (error) => {
  db.close();
  console.error(error.message);
  process.exit(1);
});
function shutdown() {
  clearInterval(backupTimer);
  clearInterval(historyTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
