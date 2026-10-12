import { existsSync, linkSync, unlinkSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { SqliteDatabase } from "../server/db/sqlite";
import { migrateDatabase } from "../server/db/migrate";
import { loadSnapshot } from "../server/db/repository";
import { snapshotFingerprint } from "../shared/snapshot";
import { backupDatabase } from "./backup-local";
import { databasePath, projectRoot } from "./local-database";
const source = process.argv[2];
if (!source || !existsSync(source))
  throw new Error("Usage: npm run db:import -- /absolute/path/source.sqlite (stop the app first)");
if (existsSync(databasePath))
  throw new Error("Destination database already exists. Refusing to overwrite it.");
mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
const staging = `${databasePath}.importing`;
if (existsSync(staging)) throw new Error("An unfinished import exists. Inspect it before retrying.");
const original = new SqliteDatabase(resolve(source), true);
try {
  const before = await snapshotFingerprint(await loadSnapshot(original));
  const backup = backupDatabase(resolve(source));
  backupDatabase(resolve(source), staging);
  const imported = new SqliteDatabase(staging);
  try {
    // Preserve the applied SQL migration history of older installations.
    const legacy = imported.connection
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'")
      .get();
    if (legacy) {
      const directory = resolve(projectRoot, "server/db/migrations");
      const known = readdirSync(directory).filter((name) => /^\d+.*\.sql$/.test(name));
      const applied = imported.connection.prepare("SELECT name FROM d1_migrations ORDER BY id").all();
      if (applied.some((row) => !known.includes(String(row.name))))
        throw new Error("Source has unknown migrations.");
      imported.atomic(() => {
        imported.connection.exec(
          "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
        );
        for (const row of applied) {
          const checksum = createHash("sha256")
            .update(readFileSync(resolve(directory, String(row.name))))
            .digest("hex");
          imported.connection
            .prepare("INSERT OR IGNORE INTO schema_migrations VALUES (?, ?, ?)")
            .run(String(row.name), checksum, new Date().toISOString());
        }
        imported.connection.exec("DROP TABLE d1_migrations; DROP TABLE IF EXISTS _cf_METADATA;");
      });
    }
    migrateDatabase(imported);
    if ((await snapshotFingerprint(await loadSnapshot(imported))) !== before)
      throw new Error("Migrated ledger differs from the source.");
    imported.connection.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const counts = imported.connection
      .prepare(
        "SELECT (SELECT count(*) FROM transactions) AS transactions, (SELECT count(*) FROM journal_lines) AS allocations, (SELECT count(*) FROM ledgers) AS ledgers",
      )
      .get();
    console.log(JSON.stringify({ verified: true, counts, backup, database: databasePath }, null, 2));
  } finally {
    imported.close();
  }
  // Publishing through a hard link refuses a destination created during the import.
  linkSync(staging, databasePath);
  unlinkSync(staging);
} catch (error) {
  for (const path of [staging, `${staging}-wal`, `${staging}-shm`]) if (existsSync(path)) unlinkSync(path);
  throw error;
} finally {
  original.close();
}
