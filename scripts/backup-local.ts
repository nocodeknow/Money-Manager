import { existsSync, mkdirSync, chmodSync, readdirSync, unlinkSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { SqliteDatabase } from "../server/db/sqlite";
import { databasePath, projectRoot } from "./local-database";
export function backupDatabase(source = databasePath, destination?: string) {
  if (!existsSync(source)) throw new Error("Ledger database does not exist.");
  const directory = resolve(
    process.env.MONEY_MANAGER_BACKUPS ?? resolve(projectRoot, "private/backups/sqlite"),
  );
  const target = resolve(
    destination ?? resolve(directory, `ledger-${new Date().toISOString().replaceAll(":", "-")}.sqlite`),
  );
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const db = new SqliteDatabase(source, true);
  try {
    // SQLite takes a consistent snapshot, including committed WAL data.
    db.connection.prepare("VACUUM INTO ?").run(target);
    chmodSync(target, 0o600);
    const copy = new SqliteDatabase(target, true);
    try {
      if (
        copy.connection.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
        copy.connection.prepare("PRAGMA foreign_key_check").all().length
      )
        throw new Error("Backup integrity verification failed.");
    } finally {
      copy.close();
    }
  } finally {
    db.close();
  }
  return target;
}
export function pruneBackups(directory: string, keep = 30) {
  const files = readdirSync(directory)
    .filter((name) => /^ledger-\d{4}-.*\.sqlite$/.test(name))
    .sort()
    .reverse();
  for (const file of files.slice(keep)) unlinkSync(resolve(directory, file));
}
if (process.argv[1]?.endsWith("backup-local.ts")) console.log(backupDatabase(databasePath, process.argv[2]));
