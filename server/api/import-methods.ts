import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { importPreferencesSchema, localInboxSchema } from "../../shared/inbox";
import type { AppBindings } from "../index";
import { ApiError } from "./errors";
import { ingestInbox } from "./inbox";

export const defaultLocalInboxPath = fileURLToPath(
  new URL("../../data/imports/money-manager-inbox.json", import.meta.url),
);
export async function getImportSettings(env: AppBindings) {
  const row = await env.DB.prepare("SELECT enabled_methods FROM import_preferences WHERE id = 1").first<{
    enabled_methods: string;
  }>();
  const preferences = importPreferencesSchema.parse({
    enabledMethods: JSON.parse(row?.enabled_methods ?? '["local-json"]'),
  });
  return {
    ...preferences,
    localPath: resolve(env.INBOX_LOCAL_PATH ?? defaultLocalInboxPath),
    sheetsConfigured: Boolean(env.INBOX_SHEET_URL),
  };
}
export async function saveImportSettings(env: AppBindings, body: unknown) {
  const preferences = importPreferencesSchema.parse(body);
  await env.DB.prepare("UPDATE import_preferences SET enabled_methods = ? WHERE id = 1")
    .bind(JSON.stringify(preferences.enabledMethods))
    .run();
  return getImportSettings(env);
}
export async function syncLocalInbox(env: AppBindings) {
  const path = resolve(env.INBOX_LOCAL_PATH ?? defaultLocalInboxPath);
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
  let body: unknown;
  try {
    body = JSON.parse(contents);
  } catch {
    throw new ApiError(400, "Local file must contain valid JSON. Nothing was imported.");
  }
  const parsed = localInboxSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, `${parsed.error.issues[0]?.message} Nothing was imported.`);
  if (!parsed.data.entries.length) return { imported: 0, alreadyImported: false };
  return ingestInbox(env.DB, {
    version: 1,
    entries: parsed.data.entries.map(({ id: _id, ...entry }) => {
      void _id;
      return entry;
    }),
  });
}
