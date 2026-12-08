import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";

export interface QueryResult<T = Record<string, unknown>> {
  results: T[];
  meta: { changes: number };
}
export interface PreparedStatement {
  bind(...values: unknown[]): PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<QueryResult<T>>;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  run(): Promise<QueryResult>;
}
export interface LedgerDatabase {
  readonly checkpointConfirmation?: string;
  readonly checkpointRequestKey?: string;
  prepare(sql: string): PreparedStatement;
  batch<T = Record<string, unknown>>(statements: PreparedStatement[]): Promise<QueryResult<T>[]>;
  exec(sql: string): Promise<void>;
}

class SqliteStatement implements PreparedStatement {
  constructor(
    readonly db: SqliteDatabase,
    readonly sql: string,
    readonly values: SQLInputValue[] = [],
  ) {}
  bind(...values: unknown[]) {
    return new SqliteStatement(
      this.db,
      this.sql,
      values.map((value) => {
        if (
          value === null ||
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "bigint" ||
          value instanceof Uint8Array
        )
          return value;
        if (typeof value === "boolean") return Number(value);
        throw new TypeError("Unsupported SQLite parameter.");
      }),
    );
  }
  execute<T>(): QueryResult<T> {
    const statement = this.db.cachedStatement(this.sql);
    const trimmed = this.sql.trimStart().toUpperCase();
    const isRead = trimmed.startsWith("SELECT") || trimmed.startsWith("PRAGMA") || trimmed.startsWith("WITH");
    if (!isRead && !/\bRETURNING\b/i.test(this.sql)) {
      const info = statement.run(...this.values);
      return { results: [], meta: { changes: Number(info.changes) } };
    }
    const results = statement.all(...this.values) as T[];
    const changes = isRead
      ? 0
      : Number(this.db.cachedStatement("SELECT changes() AS changes").get()?.changes ?? 0);
    return { results, meta: { changes } };
  }
  async all<T = Record<string, unknown>>() {
    return this.execute<T>();
  }
  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.db.cachedStatement(this.sql).get(...this.values);
    return (row ? (column ? row[column] : row) : null) as T | null;
  }
  async run() {
    return this.execute<Record<string, unknown>>();
  }
}

/** One synchronous connection keeps every batch atomic without async interleaving. */
export class SqliteDatabase implements LedgerDatabase {
  readonly connection: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  constructor(path: string, readOnly = false) {
    if (path !== ":memory:" && !readOnly) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.connection = new DatabaseSync(path, { readOnly });
    this.connection.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    if (!readOnly) {
      if (path !== ":memory:") chmodSync(path, 0o600);
      this.connection.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    }
  }
  prepare(sql: string) {
    return new SqliteStatement(this, sql);
  }
  /** Reuse SQL per connection; every execution supplies its own bound values. */
  cachedStatement(sql: string) {
    const cached = this.statements.get(sql);
    if (cached) return cached;
    const statement = this.connection.prepare(sql);
    if (this.statements.size >= 128) this.statements.delete(this.statements.keys().next().value!);
    this.statements.set(sql, statement);
    return statement;
  }
  atomic<T>(action: () => T, mode: "IMMEDIATE" | "DEFERRED" = "IMMEDIATE"): T {
    this.connection.exec(`BEGIN ${mode}`);
    try {
      const result = action();
      this.connection.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        if (this.connection.isTransaction !== false) this.connection.exec("ROLLBACK");
      } catch {
        // Preserve the original root-cause error if SQLite already rolled back.
      }
      throw error;
    }
  }
  async batch<T = Record<string, unknown>>(statements: PreparedStatement[]): Promise<QueryResult<T>[]> {
    const typed = statements.map((statement) => {
      if (!(statement instanceof SqliteStatement) || statement.db !== this)
        throw new Error("Batch statements must share one connection.");
      return statement;
    });
    const isReadOnly = typed.every((statement) => {
      const trimmed = statement.sql.trimStart().toUpperCase();
      return (
        trimmed.startsWith("SELECT") ||
        trimmed.startsWith("WITH") ||
        (trimmed.startsWith("PRAGMA") && !trimmed.includes("="))
      );
    });
    return this.atomic(
      () => typed.map((statement) => statement.execute<T>()),
      isReadOnly ? "DEFERRED" : "IMMEDIATE",
    );
  }
  async exec(sql: string) {
    this.connection.exec(sql);
  }
  close() {
    this.statements.clear();
    this.connection.close();
  }
}
