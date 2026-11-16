import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

interface Chunk {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  css?: string[];
}
const manifest = JSON.parse(readFileSync("dist/.vite/manifest.json", "utf8")) as Record<string, Chunk>;
const entry = Object.keys(manifest).find((key) => manifest[key].isEntry);
if (!entry) throw new Error("Build the production assets with --manifest before measuring.");
function graph(roots: string[]) {
  const visited = new Set<string>();
  const js = new Set<string>();
  const css = new Set<string>();
  function visit(key: string) {
    if (visited.has(key)) return;
    const chunk = manifest[key];
    if (!chunk) throw new Error(`Missing manifest chunk: ${key}`);
    visited.add(key);
    js.add(chunk.file);
    for (const file of chunk.css ?? []) css.add(file);
    for (const imported of chunk.imports ?? []) visit(imported);
  }
  for (const root of roots) visit(root);
  function size(files: Set<string>) {
    let bytes = 0;
    let gzipBytes = 0;
    for (const file of files) {
      const buffer = readFileSync(join("dist", file));
      bytes += buffer.length;
      gzipBytes += gzipSync(buffer).length;
    }
    return { bytes, gzipBytes, files: [...files].sort() };
  }
  return { js: size(js), css: size(css) };
}
// Include shared/static imports once: moving bytes to another eager chunk is not a saving.
const owner = manifest["src/owner-app.tsx"] ? "src/owner-app.tsx" : entry;
const signIn = manifest["src/pages/SignIn.tsx"] ? "src/pages/SignIn.tsx" : entry;
console.log(
  JSON.stringify(
    {
      version: 1,
      harnessSha256: createHash("sha256")
        .update(readFileSync(new URL(import.meta.url)))
        .digest("hex"),
      node: process.version,
      initial: graph([entry]),
      signIn: graph([entry, signIn]),
      ownerOverview: graph([entry, owner, "src/pages/Overview.tsx"]),
      conditions:
        "Production Vite manifest static import closure; gzip per file; excludes fonts/images and speculative route preloads; not browser elapsed time",
    },
    null,
    2,
  ),
);
