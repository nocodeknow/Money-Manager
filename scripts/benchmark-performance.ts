import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { SqliteDatabase } from "../server/db/sqlite";
import { migrateDatabase } from "../server/db/migrate";
import { loadSnapshot } from "../server/db/repository";
import { deleteTransaction, saveTransaction } from "../server/api/ledger";
import { snapshotResponseSchema } from "../shared/contracts";
import { accountLedger } from "../src/lib/account-ledger";

// Always use a disposable database: never load .env or accept a database path.
const count = Number(process.argv[2] ?? 10_000);
const checkpointCount = Number(process.argv[3] ?? 0);
if (!Number.isInteger(count) || count < 1 || count > 100_000)
  throw new Error("Transaction count must be an integer between 1 and 100000.");
if (!Number.isInteger(checkpointCount) || checkpointCount < 0 || checkpointCount > 10_000)
  throw new Error("Checkpoint count must be an integer between 0 and 10000.");
const directory = mkdtempSync(join(tmpdir(), "money-manager-performance-"));
const db = new SqliteDatabase(join(directory, "benchmark.sqlite"));
let batchCalls = 0;
const measuredDb = new Proxy(db, {
  get(target, key) {
    if (key === "batch")
      return (...args: Parameters<typeof db.batch>) => {
        batchCalls++;
        return target.batch(...args);
      };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
const samples = 20;
async function measure(action: () => unknown | Promise<unknown>, setup?: () => Promise<unknown>) {
  for (let i = 0; i < 3; i++) {
    await setup?.();
    await action();
  }
  const timings: number[] = [];
  const batches: number[] = [];
  for (let i = 0; i < samples; i++) {
    await setup?.();
    batchCalls = 0;
    const start = performance.now();
    await action();
    timings.push(performance.now() - start);
    batches.push(batchCalls);
  }
  timings.sort((a, b) => a - b);
  return {
    medianMs: Number(((timings[9] + timings[10]) / 2).toFixed(2)),
    p95Ms: Number(timings[Math.ceil(samples * 0.95) - 1].toFixed(2)),
    databaseBatches: batches.reduce((sum, count) => sum + count, 0) / samples,
  };
}
try {
  migrateDatabase(db);
  db.atomic(() => {
    db.connection.exec(`INSERT INTO ledgers
      (id,kind,name,account_kind,opening_balance_paise,opened_on,sort_order)
      VALUES ('acc_bench','asset','Benchmark bank','bank',100000000,'2020-01-01',0),
      ('exp_bench','expense','Benchmark expense',NULL,0,NULL,1)`);
    const header = db.connection.prepare(`INSERT INTO transactions
      (id,date,type,description,source,account_id,modified_at)
      VALUES (?,'2026-01-15','expense',?,'manual','acc_bench','2026-01-15T00:00:00.000Z')`);
    const lines = db.connection.prepare(`INSERT INTO journal_lines
      (transaction_id,position,ledger_id,debit_paise,credit_paise)
      VALUES (?,0,'exp_bench',10000,0),(?,1,'acc_bench',0,10000)`);
    const post = db.connection.prepare("UPDATE transactions SET posted=1 WHERE id=?");
    for (let i = 0; i < count; i++) {
      const id = `tx_bench_${i.toString().padStart(6, "0")}`;
      header.run(id, `Synthetic expense ${i}`);
      lines.run(id, id);
      post.run(id);
    }
    const checkpoint = db.connection.prepare(`INSERT INTO reconciliation_checkpoints
      (id,date,created_at,invalidated_at,invalidated_from)
      VALUES (?,'2025-12-31','2026-01-01T00:00:00.000Z','2026-01-02T00:00:00.000Z','2025-12-30')`);
    for (let i = 0; i < checkpointCount; i++) checkpoint.run(`checkpoint_${i}`);
  });
  const snapshot = await loadSnapshot(db);
  if (snapshot.transactions.length !== count) throw new Error("Unexpected fixture size.");
  const json = JSON.stringify(snapshot);
  const read = await measure(() => loadSnapshot(measuredDb));
  const serialize = await measure(() => JSON.stringify(snapshot));
  const parseAndValidate = await measure(() => snapshotResponseSchema.parse(JSON.parse(json)));
  const ledger = await measure(() =>
    accountLedger(snapshot.accounts[0], snapshot.transactions, "2026-11-16"),
  );
  let sequence = 0;
  const create = await measure(() =>
    saveTransaction(
      measuredDb,
      {
        id: `tx_write_${sequence++}`,
        date: "2026-01-16",
        type: "expense",
        description: "Synthetic benchmark write",
        accountId: "acc_bench",
        lines: [
          { ledgerId: "exp_bench", debit: 100, credit: 0 },
          { ledgerId: "acc_bench", debit: 0, credit: 100 },
        ],
      },
      "create",
    ),
  );
  let edit = 0;
  const update = await measure(() =>
    saveTransaction(
      measuredDb,
      {
        id: "tx_bench_000000",
        date: "2026-01-15",
        type: "expense",
        description: `Benchmark edit ${edit++}`,
        accountId: "acc_bench",
        lines: [
          { ledgerId: "exp_bench", debit: 100, credit: 0 },
          { ledgerId: "acc_bench", debit: 0, credit: 100 },
        ],
      },
      "update",
    ),
  );
  let deleteSequence = 0;
  let deleteId = "";
  const prepareDelete = async () => {
    deleteId = `tx_delete_${deleteSequence++}`;
    await saveTransaction(
      db,
      {
        id: deleteId,
        date: "2026-01-16",
        type: "expense",
        description: "Benchmark delete",
        accountId: "acc_bench",
        lines: [
          { ledgerId: "exp_bench", debit: 100, credit: 0 },
          { ledgerId: "acc_bench", debit: 0, credit: 100 },
        ],
      },
      "create",
    );
  };
  await prepareDelete();
  const remove = await measure(() => deleteTransaction(measuredDb, deleteId), prepareDelete);
  const plans = db.connection
    .prepare(
      `EXPLAIN QUERY PLAN
    SELECT j.transaction_id,j.position FROM journal_lines j
    JOIN transactions t ON t.id=j.transaction_id WHERE t.posted=1
    ORDER BY j.position,j.transaction_id`,
    )
    .all();
  const retentionPlan = db.connection
    .prepare(
      `EXPLAIN QUERY PLAN DELETE FROM transaction_history
    WHERE id NOT IN (SELECT id FROM transaction_history ORDER BY id DESC LIMIT 1000)`,
    )
    .all();
  console.log(
    JSON.stringify(
      {
        version: 2,
        harnessSha256: createHash("sha256")
          .update(readFileSync(new URL(import.meta.url)))
          .digest("hex"),
        node: process.version,
        fixture: {
          transactions: count,
          journalLines: count * 2,
          ledgers: 2,
          invalidatedCheckpoints: checkpointCount,
        },
        conditions:
          "Disposable disk SQLite; WAL; synchronous=FULL; warm sequential samples; no HTTP/auth/React render or D1 network latency; history initially empty; no active checkpoints",
        samples,
        snapshotSha256: createHash("sha256").update(json).digest("hex"),
        payload: { jsonBytes: Buffer.byteLength(json), gzipBytes: gzipSync(json).length },
        read,
        serialize,
        parseAndValidate,
        ledger,
        create,
        update,
        remove,
        journalOrderPlan: plans,
        historyRetentionPlan: retentionPlan,
      },
      null,
      2,
    ),
  );
} finally {
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
