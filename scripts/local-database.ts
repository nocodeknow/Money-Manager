import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { parse, type ParseError } from "jsonc-parser";
import { z } from "zod";
// Explicitly offline; no API tokens, remote D1 bindings or Cloudflare account needed.
export const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const localId = "00000000-0000-0000-0000-000000000001";
export async function openLocalDatabase() {
  const configText = await readFile(resolve(projectRoot, "wrangler.jsonc"), "utf8");
  const parseErrors: ParseError[] = [];
  const parsed: unknown = parse(configText, parseErrors, { allowTrailingComma: true });
  if (parseErrors.length) throw new Error("Invalid wrangler.jsonc.");
  const config = z
    .object({
      compatibility_date: z.string(),
      compatibility_flags: z.array(z.string()).optional(),
      d1_databases: z
        .array(z.object({ binding: z.literal("DB"), database_id: z.literal(localId) }))
        .length(1),
    })
    .parse(parsed);
  // Wrangler uses this compatibility adapter for its v3 local persistence layout.
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response(null, { status: 404 }); } };",
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      d1Databases: { DB: localId },
      resourcePersistencePath: resolve(projectRoot, ".wrangler/state/v3"),
    }),
  );
  const db = await mf.getD1Database("DB");
  return { mf, db };
}
