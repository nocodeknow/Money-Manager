import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { bootstrapLocalDatabase } from "../server/db/bootstrap";
import { loadSnapshot } from "../server/db/repository";
import { openLocalDatabase, projectRoot } from "./local-database";

const { mf, db } = await openLocalDatabase();
try {
  const input: unknown = JSON.parse(
    await readFile(resolve(projectRoot, "private/initial-ledger.json"), "utf8"),
  );
  const status = await bootstrapLocalDatabase(db, input);
  const snapshot = await loadSnapshot(db);
  console.log(
    JSON.stringify(
      {
        target: "local D1",
        status,
        accounts: snapshot.accounts.length,
        people: snapshot.people.length,
        categories: snapshot.categories.length,
        transactions: snapshot.transactions.length,
        splits: snapshot.transactions.filter((tx) => tx.type === "split").length,
      },
      null,
      2,
    ),
  );
} finally {
  await mf.dispose();
}
