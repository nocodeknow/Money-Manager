import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { projectRoot } from "./local-database";
import { SqliteDatabase } from "../server/db/sqlite";
import { restoreCloudflareSql } from "./cloudflare-export";

const environment = process.argv[2];
if (environment !== "staging" && environment !== "production")
  throw new Error("Usage: npm run cloud:backup -- staging|production");
const directory = resolve(
  process.env.MONEY_MANAGER_CLOUD_BACKUPS ?? resolve(projectRoot, "private/backups/cloudflare"),
);
mkdirSync(directory, { recursive: true, mode: 0o700 });
const output = resolve(directory, `${environment}-${new Date().toISOString().replaceAll(":", "-")}.sql`);
if (existsSync(output)) throw new Error("Backup already exists. Refusing to overwrite it.");
try {
  // Wrangler prints a signed download URL. Keep it out of terminal/CI logs.
  execFileSync(
    process.execPath,
    [
      resolve(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
      "d1",
      "export",
      "DB",
      "--remote",
      "--output",
      output,
      ...(environment === "staging" ? ["--env", "staging"] : []),
    ],
    { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"] },
  );
} catch {
  throw new Error("Cloud database export failed. Check Cloudflare authentication and database availability.");
}
chmodSync(output, 0o600);
const verification = new SqliteDatabase(`${output}.verifying.sqlite`);
try {
  const manifest = restoreCloudflareSql(verification, readFileSync(output, "utf8"));
  verification.connection.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  writeFileSync(`${output}.manifest.json`, JSON.stringify(manifest, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
} finally {
  verification.close();
}
renameSync(`${output}.verifying.sqlite`, `${output}.sqlite`);
console.log(JSON.stringify({ environment, backup: output, restoreVerified: true }));
