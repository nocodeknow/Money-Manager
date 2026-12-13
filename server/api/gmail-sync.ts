import type { LedgerDatabase } from "../db/sqlite";
import { stageRawEvent } from "./raw-ingest";

export interface GmailSyncEnv {
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
  GMAIL_WATCH_TOPIC?: string;
  GMAIL_WATCH_LABEL_ID?: string;
}

interface GmailWatchStateRow {
  id: number;
  email_address: string | null;
  history_id: string | null;
  expiration: string | null;
  last_synced_at: string | null;
  last_renewed_at: string | null;
  last_error: string | null;
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailMessagePart {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessageResponse {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  historyId?: string;
  payload?: GmailMessagePart;
}

const RENEW_WINDOW_MS = 48 * 60 * 60 * 1000;

export class GmailSyncError extends Error {}

function resolveGmailOAuthCredentials(env: GmailSyncEnv) {
  return {
    clientId: env.GMAIL_CLIENT_ID || env.GOOGLE_CLIENT_ID,
    clientSecret: env.GMAIL_CLIENT_SECRET || env.GOOGLE_CLIENT_SECRET,
    refreshToken: env.GMAIL_REFRESH_TOKEN,
  };
}

export function hasGmailOAuthConfig(env: GmailSyncEnv): boolean {
  const { clientId, clientSecret, refreshToken } = resolveGmailOAuthCredentials(env);
  return Boolean(clientId && clientSecret && refreshToken);
}

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

const HTML_ONLY_STUB_RE =
  /^(?:please\s+)?(?:enable\s+html|use\s+an?\s+html[- ]?(?:capable|compatible)|view(?:\s+this\s+(?:email|message))?\s+in\s+(?:an?\s+)?(?:html|web\s+browser|browser))/i;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (match, dec: string) => {
      const code = Number(dec);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });
}

function stripHtml(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isUsablePlainText(plain: string, hasHtmlFallback: boolean): boolean {
  if (!/[a-z0-9]/i.test(plain)) return false;
  if (hasHtmlFallback && plain.length < 160 && HTML_ONLY_STUB_RE.test(plain)) return false;
  return true;
}

export function extractGmailBodyText(payload: GmailMessagePart | undefined, snippet = ""): string {
  if (!payload) return snippet;
  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  const walk = (part: GmailMessagePart) => {
    const mime = part.mimeType?.toLowerCase() ?? "";
    if (part.body?.data) {
      if (mime === "text/plain" || mime === "") {
        plainParts.push(decodeBase64Url(part.body.data));
      } else if (mime === "text/html") {
        htmlParts.push(decodeBase64Url(part.body.data));
      }
    }
    if (part.parts) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);
  const plain = plainParts.join("\n").trim();
  const html = htmlParts.map(stripHtml).join("\n").trim();
  if (isUsablePlainText(plain, Boolean(html))) return plain;
  return html || snippet || plain;
}

function getHeader(headers: GmailHeader[] | undefined, name: string): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  const found = headers.find((h) => h.name?.toLowerCase() === target);
  return found?.value?.trim() || null;
}

function maxHistoryId(...values: (string | null | undefined)[]): string | null {
  let best: bigint | null = null;
  for (const val of values) {
    if (!val || !/^\d+$/.test(val)) continue;
    const n = BigInt(val);
    if (best === null || n > best) best = n;
  }
  return best === null ? null : best.toString();
}

export async function refreshGmailAccessToken(
  env: GmailSyncEnv,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const { clientId, clientSecret, refreshToken } = resolveGmailOAuthCredentials(env);
  if (!clientId || !clientSecret || !refreshToken) {
    throw new GmailSyncError("Gmail OAuth credentials are not configured.");
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const payload: unknown = await res.json().catch(() => null);
    const code = payload && typeof payload === "object" && "error" in payload ? payload.error : null;
    const detail =
      typeof code === "string" &&
      [
        "invalid_grant",
        "invalid_client",
        "unauthorized_client",
        "deleted_client",
        "invalid_scope",
        "admin_policy_enforced",
      ].includes(code)
        ? `, ${code}`
        : "";
    throw new GmailSyncError(`Gmail OAuth token refresh failed (HTTP ${res.status}${detail}).`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new GmailSyncError("Gmail OAuth response is missing the access token.");
  }
  return data.access_token;
}

async function gmailGetJson<T>(
  url: string,
  accessToken: string,
  fetchFn: typeof fetch,
): Promise<{ status: number; data: T | null }> {
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return { status: 404, data: null };
  if (!res.ok) {
    const path = new URL(url).pathname;
    const operation = path.endsWith("/history")
      ? "history list"
      : path.endsWith("/messages")
        ? "message list"
        : "message fetch";
    throw new GmailSyncError(`Gmail API ${operation} failed (HTTP ${res.status}).`);
  }
  return { status: res.status, data: (await res.json()) as T };
}

async function listRecentMessageIds(
  accessToken: string,
  labelId: string | undefined,
  fetchFn: typeof fetch,
): Promise<string[]> {
  const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
  url.searchParams.set("maxResults", "20");
  if (labelId) url.searchParams.set("labelIds", labelId);
  const { data } = await gmailGetJson<{ messages?: { id: string }[] }>(url.toString(), accessToken, fetchFn);
  return (data?.messages ?? []).map((m) => m.id);
}

export async function syncGmailHistory(
  db: LedgerDatabase,
  env: GmailSyncEnv,
  incoming?: { emailAddress?: string; historyId?: string },
  fetchFn: typeof fetch = fetch,
): Promise<{ staged: number; skipped: number; pendingIds: string[]; historyId: string | null }> {
  const accessToken = await refreshGmailAccessToken(env, fetchFn);
  const state = await db.prepare("SELECT * FROM gmail_watch_state WHERE id = 1").first<GmailWatchStateRow>();

  const labelId = env.GMAIL_WATCH_LABEL_ID?.trim() || undefined;
  const messageIds = new Set<string>();
  let latestHistoryId = maxHistoryId(state?.history_id, incoming?.historyId);

  if (!state?.history_id) {
    const recent = await listRecentMessageIds(accessToken, labelId, fetchFn);
    for (const id of recent) messageIds.add(id);
  } else {
    let pageToken: string | undefined;
    let historyExpired = false;
    do {
      const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/history");
      url.searchParams.set("startHistoryId", state.history_id);
      url.searchParams.set("historyTypes", "messageAdded");
      if (labelId) url.searchParams.set("labelId", labelId);
      if (pageToken) url.searchParams.set("pageToken", pageToken);

      const res = await gmailGetJson<{
        history?: Array<{ messagesAdded?: Array<{ message?: { id?: string; labelIds?: string[] } }> }>;
        nextPageToken?: string;
        historyId?: string;
      }>(url.toString(), accessToken, fetchFn);

      if (res.status === 404) {
        historyExpired = true;
        break;
      }
      latestHistoryId = maxHistoryId(latestHistoryId, res.data?.historyId);
      for (const item of res.data?.history ?? []) {
        for (const added of item.messagesAdded ?? []) {
          const msg = added.message;
          if (!msg?.id) continue;
          if (labelId && msg.labelIds && !msg.labelIds.includes(labelId)) continue;
          messageIds.add(msg.id);
        }
      }
      pageToken = res.data?.nextPageToken;
    } while (pageToken);

    if (historyExpired) {
      const recent = await listRecentMessageIds(accessToken, labelId, fetchFn);
      for (const id of recent) messageIds.add(id);
    }
  }

  let staged = 0;
  let skipped = 0;
  const pendingIds: string[] = [];

  for (const id of messageIds) {
    const exists = await db
      .prepare("SELECT id FROM raw_ingest_events WHERE source = 'gmail' AND external_id = ?")
      .bind(id)
      .first<{ id: string }>();
    if (exists) {
      skipped += 1;
      continue;
    }

    const { status, data: msg } = await gmailGetJson<GmailMessageResponse>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
      accessToken,
      fetchFn,
    );
    if (status === 404 || !msg) {
      skipped += 1;
      continue;
    }

    latestHistoryId = maxHistoryId(latestHistoryId, msg.historyId);
    const headers = msg.payload?.headers;
    const sender = getHeader(headers, "From");
    const subject = getHeader(headers, "Subject");
    const dateHeader = getHeader(headers, "Date");
    const occurredAt =
      msg.internalDate && /^\d+$/.test(msg.internalDate)
        ? new Date(Number(msg.internalDate)).toISOString()
        : dateHeader;
    const bodyText = extractGmailBodyText(msg.payload, msg.snippet ?? "");
    if (!bodyText.trim()) {
      skipped += 1;
      continue;
    }

    const res = await stageRawEvent(db, {
      source: "gmail",
      externalId: msg.id,
      occurredAt,
      sender,
      subject,
      bodyText,
      metadata: {
        threadId: msg.threadId ?? null,
        labelIds: msg.labelIds ?? [],
        historyId: msg.historyId ?? null,
      },
    });
    if (res.inserted) {
      staged += 1;
      if (res.status === "pending") pendingIds.push(res.id);
    } else skipped += 1;
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO gmail_watch_state (id, email_address, history_id, last_synced_at, last_error)
       VALUES (1, ?, ?, ?, NULL)
       ON CONFLICT(id) DO UPDATE SET
         email_address = COALESCE(excluded.email_address, gmail_watch_state.email_address),
         history_id = COALESCE(excluded.history_id, gmail_watch_state.history_id),
         last_synced_at = excluded.last_synced_at,
         last_error = NULL`,
    )
    .bind(incoming?.emailAddress ?? null, latestHistoryId, now)
    .run();

  return { staged, skipped, pendingIds, historyId: latestHistoryId };
}

export async function ensureGmailWatch(
  db: LedgerDatabase,
  env: GmailSyncEnv,
  force = false,
  fetchFn: typeof fetch = fetch,
): Promise<{ configured: boolean; renewed: boolean; expiration?: string | null; historyId?: string | null }> {
  if (!hasGmailOAuthConfig(env) || !env.GMAIL_WATCH_TOPIC) {
    return { configured: false, renewed: false };
  }

  const state = await db.prepare("SELECT * FROM gmail_watch_state WHERE id = 1").first<GmailWatchStateRow>();

  if (!force && state?.expiration) {
    const expiresMs = Date.parse(state.expiration);
    if (Number.isFinite(expiresMs) && expiresMs - Date.now() > RENEW_WINDOW_MS) {
      return {
        configured: true,
        renewed: false,
        expiration: state.expiration,
        historyId: state.history_id,
      };
    }
  }

  const accessToken = await refreshGmailAccessToken(env, fetchFn);
  const labelId = env.GMAIL_WATCH_LABEL_ID?.trim();
  const payload: Record<string, unknown> = {
    topicName: env.GMAIL_WATCH_TOPIC,
  };
  if (labelId) {
    payload.labelIds = [labelId];
    payload.labelFilterBehavior = "INCLUDE";
  }

  const res = await fetchFn("https://gmail.googleapis.com/gmail/v1/users/me/watch", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const msg = `Gmail watch() failed (${res.status}).`;
    await db
      .prepare(
        `INSERT INTO gmail_watch_state (id, last_error) VALUES (1, ?)
         ON CONFLICT(id) DO UPDATE SET last_error = excluded.last_error`,
      )
      .bind(msg)
      .run();
    throw new Error(msg);
  }

  const data = (await res.json()) as { historyId?: string; expiration?: string };
  const expirationIso =
    data.expiration && /^\d+$/.test(data.expiration) ? new Date(Number(data.expiration)).toISOString() : null;
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO gmail_watch_state (id, history_id, expiration, last_renewed_at, last_error)
       VALUES (1, ?, ?, ?, NULL)
       ON CONFLICT(id) DO UPDATE SET
         history_id = COALESCE(gmail_watch_state.history_id, excluded.history_id),
         expiration = excluded.expiration,
         last_renewed_at = excluded.last_renewed_at,
         last_error = NULL`,
    )
    .bind(data.historyId ?? null, expirationIso, now)
    .run();

  return {
    configured: true,
    renewed: true,
    expiration: expirationIso,
    historyId: state?.history_id ?? data.historyId ?? null,
  };
}
