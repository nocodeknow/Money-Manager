import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod/v4";

const root = fileURLToPath(new URL("../", import.meta.url));
const resultSchema = z
  .array(z.object({ success: z.literal(true), results: z.array(z.object({ name: z.string() })) }))
  .length(1);
export function pendingMigrations(files: string[], output: unknown) {
  const applied = new Set(resultSchema.parse(output)[0].results.map((row) => row.name));
  return files.filter((name) => /^\d+.*\.sql$/.test(name) && !applied.has(name)).sort();
}
export function releasePreflight() {
  for (const [binding, table, directory] of [
    ["DB", "d1_migrations", "server/db/migrations"],
    ["AUTH_DB", "auth_migrations", "server/auth/migrations"],
  ]) {
    // Fixed identifiers; SELECT only. Missing tables, invalid output and auth errors fail closed.
    const output = execFileSync(
      process.execPath,
      [
        "node_modules/wrangler/bin/wrangler.js",
        "d1",
        "execute",
        binding,
        "--remote",
        "--env",
        "",
        "--command",
        `SELECT name FROM ${table} ORDER BY name`,
        "--json",
      ],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    const pending = pendingMigrations(readdirSync(`${root}/${directory}`), JSON.parse(output));
    if (pending.length)
      throw new Error(
        `${binding} has unapplied migrations: ${pending.join(", ")}. Back up, rehearse and apply migrations before releasing.`,
      );
    console.log(`${binding}: all required migrations applied.`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) releasePreflight();
