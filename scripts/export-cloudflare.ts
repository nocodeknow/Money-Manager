import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { backupDatabase } from "./backup-local";
import { cloudflareExport, databaseManifest } from "./cloudflare-export";
import { databasePath, projectRoot } from "./local-database";
import { SqliteDatabase } from "../server/db/sqlite";

const directory = resolve(projectRoot, "private/cloudflare", new Date().toISOString().replaceAll(":", "-"));
mkdirSync(directory, { recursive: true, mode: 0o700 });
const backup = backupDatabase(databasePath, resolve(directory, "source.sqlite"));
const source = new SqliteDatabase(backup, true);
const restored = new SqliteDatabase(resolve(directory, "round-trip.sqlite"));
try {
  const exported = cloudflareExport(source);
  restored.atomic(() => restored.connection.exec(exported.sql));
  if (JSON.stringify(databaseManifest(restored)) !== JSON.stringify(exported.manifest))
    throw new Error("SQL round-trip verification failed.");
  if (restored.connection.prepare("PRAGMA foreign_key_check").all().length)
    throw new Error("SQL round-trip foreign key verification failed.");
  restored.connection.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  writeFileSync(resolve(directory, "ledger.sql"), exported.sql, { mode: 0o600, flag: "wx" });
  writeFileSync(resolve(directory, "manifest.json"), JSON.stringify(exported.manifest, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
} finally {
  restored.close();
  source.close();
}
renameSync(resolve(directory, "round-trip.sqlite"), resolve(directory, "verified.sqlite"));
console.log(JSON.stringify({ verified: true, directory }));
