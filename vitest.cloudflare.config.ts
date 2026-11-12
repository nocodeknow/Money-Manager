import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { unstable_splitSqlQuery } from "wrangler";
import { SqliteDatabase } from "./server/db/sqlite";
import { migrateDatabase } from "./server/db/migrate";
import { bootstrapLocalDatabase } from "./server/db/bootstrap";
import { cloudflareExport } from "./scripts/cloudflare-export";
import { fixture } from "./src/test/fixtures/ledger";
import { testAuthEnvironment } from "./cloudflare/test/auth-fixture";

export default defineConfig(async () => {
  const source = new SqliteDatabase(":memory:");
  let exported;
  try {
    migrateDatabase(source);
    await bootstrapLocalDatabase(source, fixture);
    exported = cloudflareExport(source);
  } finally {
    source.close();
  }
  return {
    plugins: [
      cloudflareTest({
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc", environment: "staging" },
        miniflare: {
          d1Databases: ["DB", "EXPORT_DB"],
          bindings: {
            TEST_MIGRATIONS: await readD1Migrations("./server/db/migrations"),
            TEST_AUTH_MIGRATIONS: await readD1Migrations("./server/auth/migrations"),
            TEST_EXPORT: unstable_splitSqlQuery(exported.sql),
            INBOX_SHEET_URL: "",
            ...testAuthEnvironment,
          },
        },
      }),
    ],
    test: {
      include: ["cloudflare/test/**/*.test.ts"],
      testTimeout: 30_000,
      hookTimeout: 30_000,
      fileParallelism: false,
    },
  };
});
