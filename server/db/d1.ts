import type { LedgerDatabase, PreparedStatement, QueryResult } from "./sqlite";

class D1Statement implements PreparedStatement {
  constructor(
    readonly database: D1Database,
    readonly statement: D1PreparedStatement,
  ) {}
  bind(...values: unknown[]) {
    return new D1Statement(
      this.database,
      this.statement.bind(...values.map((value) => (typeof value === "boolean" ? Number(value) : value))),
    );
  }
  all<T = Record<string, unknown>>() {
    return this.statement.all<T>();
  }
  first<T = Record<string, unknown>>(column?: string) {
    return column === undefined ? this.statement.first<T>() : this.statement.first<T>(column);
  }
  run() {
    return this.statement.run();
  }
}

/** One D1 batch is one transaction. Never split a financial write across batches. */
export class D1LedgerDatabase implements LedgerDatabase {
  constructor(readonly database: D1Database) {}
  prepare(sql: string) {
    return new D1Statement(this.database, this.database.prepare(sql));
  }
  batch<T = Record<string, unknown>>(statements: PreparedStatement[]): Promise<QueryResult<T>[]> {
    if (!statements.length) return Promise.resolve([]);
    return this.database.batch<T>(
      statements.map((statement) => {
        if (!(statement instanceof D1Statement) || statement.database !== this.database)
          throw new Error("Batch statements must share one database.");
        return statement.statement;
      }),
    );
  }
  async exec(sql: string) {
    await this.database.exec(sql);
  }
}
