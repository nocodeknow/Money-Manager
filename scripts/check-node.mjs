import process from "node:process";
import { pathToFileURL } from "node:url";
export function assertSupportedNode(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  if (!((major === 22 && minor >= 13) || major >= 24)) {
    throw new Error(
      `Unsupported Node ${version}. Run nvm use (see .nvmrc) before installing, checking or releasing.`,
    );
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) assertSupportedNode();
