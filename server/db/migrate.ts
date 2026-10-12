import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import type { SqliteDatabase } from "./sqlite";
const directory = fileURLToPath(new URL("./migrations/", import.meta.url));
export function migrateDatabase(db: SqliteDatabase) {
  db.atomic(() => {
    db.connection.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
    );
    for (const name of readdirSync(directory)
      .filter((name) => /^\d+.*\.sql$/.test(name))
      .sort()) {
      const sql = readFileSync(`${directory}/${name}`, "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const applied = db.connection
        .prepare("SELECT checksum FROM schema_migrations WHERE name = ?")
        .get(name);
      if (applied) {
        if (applied.checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      db.connection.exec(sql);
      db.connection
        .prepare("INSERT INTO schema_migrations VALUES (?, ?, ?)")
        .run(name, checksum, new Date().toISOString());
    }
  });
}
