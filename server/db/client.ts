import { drizzle } from "drizzle-orm/sqlite-proxy";
import type { LedgerDatabase, PreparedStatement } from "./sqlite";
import * as schema from "./schema";

// Drizzle's asynchronous query interface runs against our local SQLite connection.
export const createDatabase = (binding: LedgerDatabase) =>
  drizzle(
    async (sql, params, method) => {
      const statement = binding.prepare(sql).bind(...params);
      if (method === "run") {
        await statement.run();
        return { rows: [] };
      }
      const { results } = await statement.all<Record<string, unknown>>();
      const rows = results.map((row) => Object.values(row));
      return { rows: method === "get" ? rows[0] : rows };
    },
    async (queries) => {
      const results = await binding.batch<Record<string, unknown>>(
        queries.map((query) => binding.prepare(query.sql).bind(...query.params)),
      );
      return results.map((result, i) => {
        const rows = result.results.map((row) => Object.values(row));
        return { rows: queries[i].method === "get" ? rows[0] : rows };
      });
    },
    { schema },
  );

export function prepareQuery(
  binding: LedgerDatabase,
  query: { toSQL(): { sql: string; params: unknown[] } },
): PreparedStatement {
  const compiled = query.toSQL();
  return binding.prepare(compiled.sql).bind(...compiled.params);
}
