import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SqliteDatabase } from "../server/db/sqlite";

const migrationsDirectory = fileURLToPath(new URL("../server/db/migrations/", import.meta.url));
const identifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** D1 dumps may insert child rows before their parent tables exist. Offline restore only. */
export function restoreCloudflareSql(db: SqliteDatabase, sql: string) {
  if (
    db.connection
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1")
      .get()
  )
    throw new Error("Backup verification requires an empty local database.");
  db.connection.exec("PRAGMA foreign_keys=OFF");
  try {
    db.atomic(() => db.connection.exec(sql));
  } finally {
    db.connection.exec("PRAGMA foreign_keys=ON");
  }
  if (
    db.connection.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
    db.connection.prepare("PRAGMA foreign_key_check").all().length
  )
    throw new Error("Restored cloud backup failed integrity verification.");
  return databaseManifest(db);
}
function literal(value: unknown): string {
  if (value === null) return "NULL";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") {
    if (value.includes("\0")) return `CAST(X'${Buffer.from(value).toString("hex")}' AS TEXT)`;
    return `'${value.replaceAll("'", "''")}'`;
  }
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString("hex")}'`;
  throw new Error("Unsupported database value.");
}

function tableRows(db: SqliteDatabase, name: string) {
  const columns = db.connection.prepare(`PRAGMA table_info(${identifier(name)})`).all();
  const names = columns.map((column) => String(column.name));
  const from = `FROM ${identifier(name)} ${name === "sqlite_sequence" ? "WHERE name != 'd1_migrations'" : ""} ORDER BY ${names.map((column) => `${identifier(name)}.${identifier(column)}`).join(",")}`;
  const rows = db.connection.prepare(`SELECT * ${from}`).all();
  // node:sqlite truncates TEXT containing NUL on direct reads. Decode SQLite's full UTF-8 bytes.
  const hex = db.connection
    .prepare(
      `SELECT ${names.map((column) => `hex(${identifier(column)}) AS ${identifier(column)}`).join(",")} ${from}`,
    )
    .all();
  return rows.map((row, i) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        typeof value === "string" ? Buffer.from(String(hex[i][key]), "hex").toString("utf8") : value,
      ]),
    ),
  );
}

export function databaseManifest(db: SqliteDatabase) {
  const tables = db.connection
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '_cf_%' ORDER BY name")
    .all();
  return tables
    .map(({ name }) => String(name))
    .filter((name) => !name.startsWith("sqlite_") || name === "sqlite_sequence")
    .filter((name) => name !== "d1_migrations")
    .map((name) => {
      const rows = tableRows(db, name);
      return {
        name,
        rows: rows.length,
        sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
      };
    });
}

/** Export a consistent backup, not the live connection. Import only into an empty D1. */
export function cloudflareExport(db: SqliteDatabase) {
  const applied = db.connection.prepare("SELECT name,checksum FROM schema_migrations ORDER BY name").all();
  const known = readdirSync(migrationsDirectory)
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();
  if (
    applied.length !== known.length ||
    known.some(
      (name, i) =>
        applied[i].name !== name ||
        applied[i].checksum !==
          createHash("sha256")
            .update(readFileSync(`${migrationsDirectory}/${name}`))
            .digest("hex"),
    )
  )
    throw new Error("Source migrations do not match this checkout. Migrate a backup copy first.");
  if (
    db.connection.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
    db.connection.prepare("PRAGMA foreign_key_check").all().length
  )
    throw new Error("Source database failed integrity verification.");
  const schema = db.connection
    .prepare(
      "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations' ORDER BY type,name",
    )
    .all();
  const manifest = databaseManifest(db);
  const statements = [
    "PRAGMA defer_foreign_keys=ON;",
    ...schema.filter((row) => row.type === "table").map((row) => `${row.sql};`),
  ];
  const pending = [...manifest];
  const ordered: typeof manifest = [];
  while (pending.length) {
    const index = pending.findIndex((table) =>
      db.connection
        .prepare(`PRAGMA foreign_key_list(${identifier(table.name)})`)
        .all()
        .every((fk) => fk.table === table.name || !pending.some((other) => other.name === fk.table)),
    );
    if (index < 0) throw new Error("Cannot order database tables for D1 import.");
    ordered.push(...pending.splice(index, 1));
  }
  for (const table of ordered) {
    const name = identifier(table.name);
    let rows = tableRows(db, table.name);
    const selfReferences = db.connection
      .prepare(`PRAGMA foreign_key_list(${name})`)
      .all()
      .filter((fk) => fk.table === table.name);
    if (selfReferences.length) {
      const waiting = [...rows];
      rows = [];
      while (waiting.length) {
        const index = waiting.findIndex((row) =>
          selfReferences.every(
            (fk) =>
              row[String(fk.from)] == null ||
              rows.some((parent) => parent[String(fk.to)] === row[String(fk.from)]),
          ),
        );
        if (index < 0) throw new Error(`Cannot order references in ${table.name}.`);
        rows.push(...waiting.splice(index, 1));
      }
    }
    if (table.name === "sqlite_sequence") statements.push("DELETE FROM sqlite_sequence;");
    for (const row of rows) {
      const sql = `INSERT INTO ${name} (${Object.keys(row).map(identifier).join(",")}) VALUES (${Object.values(row).map(literal).join(",")});`;
      if (Buffer.byteLength(sql) > 100_000)
        throw new Error(`A row in ${table.name} exceeds D1's SQL statement limit.`);
      statements.push(sql);
    }
  }
  // Install triggers after data: preserve posted entries, revision, checkpoints and immutable history verbatim.
  statements.push(...schema.filter((row) => row.type !== "table").map((row) => `${row.sql};`));
  statements.push(
    "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
  );
  for (const name of known) statements.push(`INSERT INTO d1_migrations (name) VALUES (${literal(name)});`);
  return { sql: statements.join("\n") + "\n", manifest };
}
