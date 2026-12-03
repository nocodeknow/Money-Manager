import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { z } from "zod/v4";
import { classifierSettingsWriteSchema, type ClassifierSettings } from "../../shared/live-classification";
import type { LedgerDatabase } from "../db/sqlite";
import { ApiError } from "./errors";

export interface ClassifierConfig {
  enabled: number;
  base_url: string;
  model: string;
  encrypted_key: string | null;
  key_suffix: string | null;
  version: number;
  importsEnabled: number;
}

export async function readClassifierConfig(db: LedgerDatabase) {
  const row = await db
    .prepare(
      `SELECT s.enabled, s.base_url, s.model, s.encrypted_key, s.key_suffix, s.version,
              (SELECT enabled FROM agent_import_state WHERE id = 1) AS importsEnabled
       FROM live_classification_settings s WHERE s.id = 1`,
    )
    .first<ClassifierConfig>();
  if (!row) throw new Error("Live classification settings are missing.");
  return row;
}

export function publicClassifierSettings(config: ClassifierConfig): ClassifierSettings {
  return {
    enabled: Boolean(config.enabled),
    baseUrl: config.base_url,
    model: config.model,
    maskedKey: config.key_suffix ? `••••${config.key_suffix}` : null,
  };
}

function endpoint(input: string) {
  if (!input) return "";
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new ApiError(400, "Enter a valid HTTPS API base URL.");
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(host) ||
    /\.(local|localhost|internal|test|invalid|onion)$/.test(host)
  ) {
    throw new ApiError(400, "Enter a public HTTPS API base URL without credentials, a query or a fragment.");
  }
  return url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}

const encryptionKey = (secret: string) =>
  Buffer.from(hkdfSync("sha256", secret, "", "money-manager/live-classification/key-v1", 32));

function encryptKey(secret: string, baseUrl: string, apiKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  cipher.setAAD(Buffer.from(baseUrl));
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

function decryptKey(secret: string, baseUrl: string, encrypted: string) {
  try {
    const record = Buffer.from(encrypted, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), record.subarray(0, 12));
    decipher.setAAD(Buffer.from(baseUrl));
    decipher.setAuthTag(record.subarray(12, 28));
    return Buffer.concat([decipher.update(record.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new ApiError(400, "The saved API key could not be read. Enter it again in Settings.");
  }
}

async function draftConfig(db: LedgerDatabase, secret: string, input: unknown) {
  const draft = classifierSettingsWriteSchema.parse(input);
  const saved = await readClassifierConfig(db);
  const baseUrl = endpoint(draft.baseUrl);
  if (draft.apiKey && !baseUrl) throw new ApiError(400, "Enter the API base URL for this key.");
  // A saved credential belongs to its configured endpoint. Require a fresh key when changing it.
  const reusable = baseUrl === saved.base_url;
  const encryptedKey = draft.apiKey
    ? encryptKey(secret, baseUrl, draft.apiKey)
    : reusable
      ? saved.encrypted_key
      : null;
  return {
    ...draft,
    baseUrl,
    encryptedKey,
    suffix: draft.apiKey ? draft.apiKey.slice(-4) : reusable ? saved.key_suffix : null,
    version: saved.version,
  };
}

function requireProvider(config: { baseUrl: string; model: string; encryptedKey: string | null }) {
  if (!config.baseUrl || !config.model || !config.encryptedKey)
    throw new ApiError(400, "Enter the API base URL, model, and API key.");
}

export async function saveClassifierSettings(db: LedgerDatabase, secret: string, input: unknown) {
  const draft = await draftConfig(db, secret, input);
  if (draft.enabled) requireProvider(draft);
  const result = await db
    .prepare(
      `UPDATE live_classification_settings SET enabled = ?, base_url = ?, model = ?, encrypted_key = ?,
        key_suffix = ?, version = version + 1, last_status = NULL, last_error = NULL, last_finished_at = NULL
        WHERE id = 1 AND version = ?`,
    )
    .bind(draft.enabled, draft.baseUrl, draft.model, draft.encryptedKey, draft.suffix, draft.version)
    .run();
  if (!result.meta.changes) throw new ApiError(409, "Settings changed. Reload them before saving.");
  return publicClassifierSettings(await readClassifierConfig(db));
}

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().min(1) }) })).min(1),
});

export async function requestClassificationCompletion(
  secret: string,
  config: { baseUrl: string; model: string; encryptedKey: string },
  messages: { role: "system" | "user"; content: string }[],
  fetcher: typeof fetch = fetch,
) {
  const apiKey = decryptKey(secret, config.baseUrl, config.encryptedKey);
  const signal = AbortSignal.timeout(20_000);
  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model, messages }),
      // Cloudflare Workers rejects redirect: "error"; handle redirects manually without forwarding Authorization.
      redirect: "manual",
      signal,
    });
  } catch {
    throw new ApiError(
      502,
      signal.aborted ? "The AI provider timed out." : "Could not reach the AI provider.",
    );
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new ApiError(502, "The AI provider redirected the request.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ApiError(502, `The AI provider returned HTTP ${response.status}.`);
  }
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let body = "";
  try {
    while (reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      body += decoder.decode(chunk.value, { stream: true });
      if (body.length > 250_000) {
        await reader.cancel();
        throw new Error("Invalid response");
      }
    }
    return completionSchema.parse(JSON.parse(body + decoder.decode())).choices[0].message.content;
  } catch {
    throw new ApiError(
      502,
      signal.aborted ? "The AI provider timed out." : "The AI provider returned an invalid response.",
    );
  }
}

export async function testClassifierConnection(db: LedgerDatabase, secret: string, input: unknown) {
  const draft = await draftConfig(db, secret, input);
  requireProvider(draft);
  await requestClassificationCompletion(
    secret,
    { baseUrl: draft.baseUrl, model: draft.model, encryptedKey: draft.encryptedKey! },
    [{ role: "user", content: "Reply with OK to verify this connection." }],
  );
  return { ok: true };
}
