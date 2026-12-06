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

function clipErrorText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (!singleLine) return null;
  return singleLine.length > 160 ? `${singleLine.slice(0, 157)}...` : singleLine;
}

function extractProviderError(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const err = (payload as { error?: unknown }).error;
  if (typeof err === "string") return clipErrorText(err);
  if (err && typeof err === "object") {
    return clipErrorText((err as { message?: unknown }).message);
  }
  return clipErrorText((payload as { message?: unknown }).message);
}

function extractMessageContent(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  let text = "";
  for (const part of content) {
    if (part && typeof part === "object" && (part as { type?: unknown }).type === "text") {
      const chunk = (part as { text?: unknown }).text;
      if (typeof chunk === "string") text += chunk;
    }
  }
  return text || null;
}

const completionChoiceSchema = z.object({
  message: z.object({ content: z.unknown() }).optional(),
  delta: z.object({ content: z.unknown() }).optional(),
  text: z.unknown().optional(),
});

const completionSchema = z.object({
  choices: z.array(completionChoiceSchema).min(1),
});

function parseCompletionPayload(body: string, contentType: string): string {
  const trimmed = body.trim();
  if (contentType.includes("text/event-stream") || trimmed.startsWith("data:")) {
    let assembled = "";
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      const chunk = JSON.parse(data) as unknown;
      const err = extractProviderError(chunk);
      if (err) throw new ApiError(502, `The AI provider returned an error: ${err}`);
      const parsed = completionSchema.safeParse(chunk);
      if (!parsed.success) continue;
      const first = parsed.data.choices[0];
      const text =
        extractMessageContent(first.delta?.content) ??
        extractMessageContent(first.message?.content) ??
        extractMessageContent(first.text);
      if (text) assembled += text;
    }
    if (assembled.trim().length > 0) return assembled;
    throw new Error("Empty SSE completion");
  }

  const parsedJson = JSON.parse(trimmed) as unknown;
  const parsed = completionSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const err = extractProviderError(parsedJson);
    if (err) throw new ApiError(502, `The AI provider returned an error: ${err}`);
    throw new Error("Invalid completion shape");
  }
  const first = parsed.data.choices[0];
  const content =
    extractMessageContent(first.message?.content) ??
    extractMessageContent(first.delta?.content) ??
    extractMessageContent(first.text);
  if (!content || !content.trim()) {
    const err = extractProviderError(parsedJson);
    if (err) throw new ApiError(502, `The AI provider returned an error: ${err}`);
    throw new Error("Empty completion content");
  }
  return content;
}

async function readBoundedBody(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let body = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    body += decoder.decode(chunk.value, { stream: true });
    if (body.length > limit) {
      await reader.cancel();
      throw new Error("Response too large");
    }
  }
  return body + decoder.decode();
}

export async function requestClassificationCompletion(
  secret: string,
  config: { baseUrl: string; model: string; encryptedKey: string },
  messages: { role: "system" | "user"; content: string }[],
  fetcher: typeof fetch = fetch,
  timeoutMs = 20_000,
) {
  const apiKey = decryptKey(secret, config.baseUrl, config.encryptedKey);
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ model: config.model, messages, stream: false }),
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
    let detail: string | null = null;
    try {
      const errorBody = await readBoundedBody(response, 4_096);
      detail = extractProviderError(JSON.parse(errorBody));
    } catch {
      await response.body?.cancel().catch(() => {});
    }
    if (signal.aborted) throw new ApiError(502, "The AI provider timed out.");
    throw new ApiError(
      502,
      detail
        ? `The AI provider returned HTTP ${response.status}: ${detail}`
        : `The AI provider returned HTTP ${response.status}.`,
    );
  }
  try {
    const body = await readBoundedBody(response, 250_000);
    return parseCompletionPayload(body, (response.headers.get("content-type") ?? "").toLowerCase());
  } catch (error) {
    if (error instanceof ApiError) throw error;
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
