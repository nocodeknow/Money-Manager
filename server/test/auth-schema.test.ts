import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { getMigrations } from "better-auth/db/migration";
import { env } from "./runtime";
import { createMoneyManagerAuth } from "../auth/config";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { loadSnapshot } from "../db/repository";
import { fixture } from "../../src/test/fixtures/ledger";

it("keeps auth migrations aligned with Better Auth without changing ledger tables", async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  const before = await loadSnapshot(env.DB);
  const directory = fileURLToPath(new URL("../auth/migrations/", import.meta.url));
  env.DB.atomic(() => {
    for (const name of readdirSync(directory)
      .filter((name) => name.endsWith(".sql"))
      .sort())
      env.DB.connection.exec(readFileSync(`${directory}/${name}`, "utf8"));
  });
  const auth = createMoneyManagerAuth(env.DB.connection, {
    baseURL: "https://money.test",
    secret: "schema-test-secret-at-least-thirty-two-characters",
    googleClientId: "test.apps.googleusercontent.com",
    googleClientSecret: "test-only",
    approvedEmails: new Set(["owner@example.test"]),
  });
  const plan = await getMigrations(auth.options);
  expect(plan.toBeCreated).toEqual([]);
  expect(plan.toBeAdded).toEqual([]);
  expect(plan.toBeAddedIndexes).toEqual([]);
  expect(plan.schemaProblems).toEqual([]);
  expect(await loadSnapshot(env.DB)).toEqual(before);
});
