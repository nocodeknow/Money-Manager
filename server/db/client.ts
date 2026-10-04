import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export const createDatabase = (binding: D1Database) => drizzle(binding, { schema });

/** Compile Drizzle queries to native D1 statements for atomic batches. */
export function prepareQuery(
  binding: D1Database,
  query: { toSQL(): { sql: string; params: unknown[] } },
): D1PreparedStatement {
  const compiled = query.toSQL();
  return binding.prepare(compiled.sql).bind(...compiled.params);
}
