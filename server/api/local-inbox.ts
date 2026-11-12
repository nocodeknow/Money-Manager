import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError } from "./errors";

export const defaultLocalInboxPath = fileURLToPath(
  new URL("../../data/imports/money-manager-inbox.json", import.meta.url),
);
export function resolveLocalInboxPath(pathOverride?: string) {
  return resolve(pathOverride ?? defaultLocalInboxPath);
}
export async function readLocalInbox(pathOverride?: string) {
  const path = resolve(pathOverride ?? defaultLocalInboxPath);
  let contents: string;
  try {
    const file = await open(path, "r");
    try {
      // Bound the read itself, even if an agent replaces or grows the file while reading.
      const buffer = Buffer.alloc(65537);
      let size = 0;
      while (size < buffer.length) {
        const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > 65536) throw new ApiError(400, "Local JSON exceeds the 64 KiB import limit.");
      contents = buffer.subarray(0, size).toString("utf8");
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      400,
      "Could not read the local JSON file. Check the path in Settings → Import methods.",
    );
  }
  return contents;
}
