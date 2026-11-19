import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const origin = "https://money-manager.meegonemad.qzz.io";
export function entryScript(html: string) {
  const entry = html.match(/<script\b[^>]*\bsrc="(\/assets\/[^"\s]+\.js)"/);
  if (!entry) throw new Error("Missing built entry script.");
  return entry[1];
}
export async function releaseSmoke() {
  const expected = entryScript(readFileSync(new URL("../dist/index.html", import.meta.url), "utf8"));
  const request = (path: string) =>
    fetch(`${origin}${path}`, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const page = await request("/");
  if (!page.ok || entryScript(await page.text()) !== expected)
    throw new Error("Production is not serving the expected build.");
  const asset = await request(expected);
  if (!asset.ok || !/javascript/.test(asset.headers.get("content-type") ?? ""))
    throw new Error("Production entry asset is unavailable.");
  const session = await request("/api/session");
  const status = (await session.json()) as { mode?: string; configured?: boolean; user?: unknown };
  if (!session.ok || status.mode !== "cloud" || status.configured !== true || status.user !== null)
    throw new Error("Anonymous production session check failed.");
  const ledger = await request("/api/snapshot");
  if (ledger.status !== 401) throw new Error("Anonymous ledger access did not return 401.");
  console.log(
    "Production smoke passed: expected build, entry asset, configured session and denied anonymous ledger access.",
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await releaseSmoke();
