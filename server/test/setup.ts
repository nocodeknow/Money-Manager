import { beforeEach, afterEach } from "vitest";
import { env } from "./runtime";
import { SqliteDatabase } from "../db/sqlite";
import { migrateDatabase } from "../db/migrate";
beforeEach(() => {
  env.DB = new SqliteDatabase(":memory:");
  migrateDatabase(env.DB);
});
afterEach(() => {
  env.DB.close();
});
