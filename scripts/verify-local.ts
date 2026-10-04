import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { snapshotFingerprint } from "../server/db/bootstrap";
import { loadSnapshot } from "../server/db/repository";
import { normalizeSnapshot } from "../server/db/snapshot";
import { openLocalDatabase, projectRoot } from "./local-database";

// Read-only migration parity check. It intentionally fails after legitimate ledger edits.
const source = normalizeSnapshot(
  JSON.parse(await readFile(resolve(projectRoot, "private/initial-ledger.json"), "utf8")),
);
const { mf, db } = await openLocalDatabase();
try {
  const snapshot = await loadSnapshot(db);
  if ((await snapshotFingerprint(source)) !== (await snapshotFingerprint(snapshot)))
    throw new Error("Local D1 differs from the initial migration source.");
  console.log(
    JSON.stringify(
      {
        target: "local D1",
        matchesMigrationSource: true,
        accounts: snapshot.accounts.length,
        people: snapshot.people.length,
        categories: snapshot.categories.length,
        transactions: snapshot.transactions.length,
        splits: snapshot.transactions.filter((tx) => tx.type === "split").length,
        allocations: snapshot.transactions.reduce((count, tx) => count + tx.lines.length, 0),
      },
      null,
      2,
    ),
  );
} finally {
  await mf.dispose();
}
