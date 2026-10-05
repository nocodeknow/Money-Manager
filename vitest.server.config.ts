import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        // API/DB tests run before the frontend build, including on a clean checkout.
        assets: { directory: "./server/test/assets" },
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations("./server/db/migrations"),
        },
      },
    }),
  ],
  test: {
    include: ["server/test/**/*.test.ts"],
    setupFiles: ["./server/test/setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
}));
