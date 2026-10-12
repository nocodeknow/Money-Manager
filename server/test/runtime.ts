import app from "../index";
import type { SqliteDatabase } from "../db/sqlite";
export const env = {
  DB: undefined as unknown as SqliteDatabase,
  INBOX_SHEET_URL: "https://example.test/inbox.csv",
};
export const SELF = { fetch: (input: string | Request, init?: RequestInit) => app.request(input, init, env) };
