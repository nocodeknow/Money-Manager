import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { SqliteDatabase } from "../server/db/sqlite";
import { migrateDatabase } from "../server/db/migrate";
export const projectRoot = fileURLToPath(new URL("../", import.meta.url));
export const databasePath = resolve(
  process.env.MONEY_MANAGER_DB ?? resolve(projectRoot, "data/ledger.sqlite"),
);
export async function openLocalDatabase() {
  const db = new SqliteDatabase(databasePath);
  try {
    migrateDatabase(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return { db };
}
