import { importPreferencesSchema, localInboxSchema } from "../../shared/inbox";
import type { AppBindings } from "../index";
import { ApiError } from "./errors";
import { ingestInbox } from "./inbox";

export async function getImportSettings(env: AppBindings) {
  const row = await env.DB.prepare("SELECT enabled_methods FROM import_preferences WHERE id = 1").first<{
    enabled_methods: string;
  }>();
  const preferences = importPreferencesSchema.parse({
    enabledMethods: JSON.parse(row?.enabled_methods ?? '["local-json"]'),
  });
  return {
    ...preferences,
    localPath:
      env.INBOX_TRANSPORT === "upload"
        ? ""
        : (await import("./local-inbox")).resolveLocalInboxPath(env.INBOX_LOCAL_PATH),
    localJsonUpload: env.INBOX_TRANSPORT === "upload",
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
  if (env.INBOX_TRANSPORT === "upload")
    throw new ApiError(400, "Choose a JSON file from your device to import.");
  const contents = await (await import("./local-inbox")).readLocalInbox(env.INBOX_LOCAL_PATH);
  let body: unknown;
  try {
    body = JSON.parse(contents);
  } catch {
    throw new ApiError(400, "Local file must contain valid JSON. Nothing was imported.");
  }
  return importInboxJson(env, body);
}
export async function importInboxJson(env: AppBindings, body: unknown) {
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
