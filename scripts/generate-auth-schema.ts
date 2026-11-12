import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { getMigrations } from "better-auth/db/migration";
import { createMoneyManagerAuth } from "../server/auth/config";

// Schema-only configuration. These values are never deployed or used to sign in.
const database = new DatabaseSync(":memory:");
try {
  const auth = createMoneyManagerAuth(database, {
    baseURL: "https://schema.example.test",
    secret: "schema-generation-only-not-a-real-secret",
    googleClientId: "schema.apps.googleusercontent.com",
    googleClientSecret: "schema-only",
    approvedEmails: new Set(["schema@example.test"]),
  });
  const migration = await getMigrations(auth.options);
  const sql = await migration.compileMigrations();
  const directory = new URL("../server/auth/migrations/", import.meta.url);
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    new URL("0000_better_auth.sql", directory),
    "-- Generated from Better Auth 1.7.22. Never edit after applying; add forward migrations.\n" + sql + "\n",
    { flag: "wx" },
  );
  console.log("Generated initial Better Auth schema. Review before applying.");
} finally {
  database.close();
}
