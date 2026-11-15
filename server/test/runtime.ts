import app from "../index";
import type { SqliteDatabase } from "../db/sqlite";
export const env = {
  DB: undefined as unknown as SqliteDatabase,
};
export const SELF = { fetch: (input: string | Request, init?: RequestInit) => app.request(input, init, env) };
