import { createHash, timingSafeEqual } from "node:crypto";
import type { LedgerDatabase } from "../db/sqlite";
import {
  rawIngestAckSchema,
  rawIngestListQuerySchema,
  type RawIngestAckResult,
  type RawIngestEventItem,
  type RawIngestListPage,
} from "../../shared/raw-ingest";
import { ApiError } from "./errors";

const MAX_BODY_CHARS = 64_000;

export interface StageRawEventInput {
  source: string;
  externalId: string;
  occurredAt?: string | null;
  sender?: string | null;
  subject?: string | null;
  bodyText: string;
  metadata?: Record<string, unknown> | null;
}

interface RawIngestRow {
  id: string;
  source: string;
  external_id: string;
  received_at: string;
  occurred_at: string | null;
  sender: string | null;
  subject: string | null;
  body_text: string;
  metadata_json: string | null;
  status: "pending" | "processed" | "ignored";
  processed_at: string | null;
  inbox_ids_json: string | null;
}

function clip(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseJsonStringArray(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : null;
  } catch {
    return null;
  }
}

function encodeCursor(receivedAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ receivedAt, id }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string): { receivedAt: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      receivedAt?: unknown;
      id?: unknown;
    };
    if (typeof parsed.receivedAt !== "string" || typeof parsed.id !== "string") {
      throw new Error("invalid");
    }
    return { receivedAt: parsed.receivedAt, id: parsed.id };
  } catch {
    throw new ApiError(400, "Invalid raw event cursor.");
  }
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

export async function verifySharedSecret(
  given: string | null | undefined,
  expected: string | undefined,
): Promise<boolean> {
  if (!expected || !given) return false;
  const [a, b] = await Promise.all([sha256Bytes(given), sha256Bytes(expected)]);
  return timingSafeEqual(a, b);
}

export function extractSecretFromRequest(
  request: Request,
  options?: { allowQueryToken?: boolean },
): string | null {
  const auth = request.headers.get("Authorization");
  const bearer = auth?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  return (
    request.headers.get("X-Forwarder-Key")?.trim() ||
    request.headers.get("X-Ingest-Secret")?.trim() ||
    bearer ||
    (options?.allowQueryToken ? new URL(request.url).searchParams.get("token")?.trim() : null) ||
    null
  );
}

const TRANSACTION_ACTION_RE =
  /\b(?:debited|credited|spent|paid|received|payment\s+of|txn|transaction\s+of|upi)\b/i;
const PAYMENT_SUCCESS_RE = /\b(?:is\s+successful|was\s+successful|was\s+paid|approved)\b/i;

const IRRELEVANT_EVENT_RULES: Array<{ reason: string; test: (text: string) => boolean }> = [
  {
    reason: "payment_reminder_or_promo",
    test: (text) =>
      (/\b(?:payment\s+reminder|bill\s+payment\s+(?:is|was)\s+due)\b/i.test(text) &&
        !PAYMENT_SUCCESS_RE.test(text)) ||
      /\b(?:action\s+required\s+on\s+your\s+amazon\s+pay\s+wallet|ekyc\s+for\s+(?:amazon\s+pay\s+)?wallet\s+is\s+due\s+to\s+expire|amazon\s+pay\s*-\s*auto\s+insurance)\b/i.test(
        text,
      ) ||
      /\brenew\s+your\b.*\bpolicy\s+at\b/i.test(text),
  },
  {
    reason: "otp_or_security_alert",
    test: (text) =>
      /\b(?:otp\s+for\s+net\s+banking\s+login|incorrect\s+otp\s+alert|successfully\s+logged\s+in\s+to\s+kotak\s+net\s+banking|netbanking\s+password\s+changed|limit\s+modification\s+on\s+kotak\s+card|activation\s*\/\s*deactivation\s+of\s+kotak\s+card)\b/i.test(
        text,
      ) ||
      (/\b(?:one\s+time\s+password|otp)\b/i.test(text) && !TRANSACTION_ACTION_RE.test(text)),
  },
  {
    reason: "declined_transaction",
    test: (text) =>
      /\bcard\s+transaction\s*[-:]\s*declined\b/i.test(text) ||
      /\btransaction\b.*\bis\s+declined\b/i.test(text) ||
      /\bdeclined\s*[-:]\s*insufficient\s+funds\b/i.test(text),
  },
  {
    reason: "bank_notice_or_advisory",
    test: (text) =>
      /\b(?:important\s+notice:\s*scheduled\s+maintenance|scheduled\s+downtime|your\s+voice\s+matters\.\s*we're\s+listening|sounding\s+too\s+good\s+to\s+be\s+true)\b/i.test(
        text,
      ) ||
      (/\basked\s+to\s+transfer\s+money\s+to\s+avoid\b/i.test(text) && /\bdigital\s+arrest\b/i.test(text)) ||
      /\bmissed\s+call\s+from\s+your\b.*\brelationship\s+manager\b/i.test(text),
  },
  {
    reason: "flipkart_delivery_status",
    test: (text) =>
      /\b(?:flipkart\.com\s+item\s+delivered|from\s+your\s+order\s+has\s+been\s+delivered|update\s+on\s+your\s+flipkart\s+order\s+for|could\s+not\s+be\s+delivered|flipkart\.com\s+item\(s\)\s+undelivered)\b/i.test(
        text,
      ),
  },
  {
    reason: "emandate_registration",
    test: (text) => /\bis\s+registered\s+for\s+e-mandate\b/i.test(text),
  },
];

export function classifyIrrelevantRawEvent(input: {
  subject?: string | null;
  bodyText: string;
}): string | null {
  const combined = `${input.subject ?? ""}\n${input.bodyText}`.trim();
  for (const rule of IRRELEVANT_EVENT_RULES) {
    if (rule.test(combined)) return rule.reason;
  }
  return null;
}

interface StagedRawEvent {
  id: string;
  inserted: boolean;
  status?: "pending" | "ignored";
  ignoredReason?: string;
}

export async function stageRawEvent(db: LedgerDatabase, input: StageRawEventInput): Promise<StagedRawEvent> {
  const source = input.source.trim().slice(0, 64);
  const externalId = input.externalId.trim().slice(0, 256);
  const bodyText = input.bodyText.slice(0, MAX_BODY_CHARS);
  if (!source || !externalId || !bodyText.trim()) {
    throw new ApiError(400, "Raw ingest event requires source, externalId, and non-empty bodyText.");
  }

  const id = crypto.randomUUID();
  const receivedAt = new Date().toISOString();
  const metadataJson = input.metadata ? JSON.stringify(input.metadata).slice(0, MAX_BODY_CHARS) : null;
  const ignoredReason = classifyIrrelevantRawEvent({
    subject: input.subject,
    bodyText,
  });
  const initialStatus = ignoredReason ? "ignored" : "pending";
  const processedAt = ignoredReason ? receivedAt : null;

  const insertResult = await db
    .prepare(
      `INSERT INTO raw_ingest_events (
        id, source, external_id, received_at, occurred_at, sender, subject, body_text, metadata_json, status, processed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(source, external_id) DO NOTHING
      RETURNING id`,
    )
    .bind(
      id,
      source,
      externalId,
      receivedAt,
      clip(input.occurredAt, 64),
      clip(input.sender, 256),
      clip(input.subject, 512),
      bodyText,
      metadataJson,
      initialStatus,
      processedAt,
    )
    .all<{ id: string }>();

  if (insertResult.results.length > 0) {
    return {
      id: insertResult.results[0].id,
      inserted: true,
      status: initialStatus,
      ...(ignoredReason ? { ignoredReason } : {}),
    };
  }

  const existing = await db
    .prepare("SELECT id FROM raw_ingest_events WHERE source = ? AND external_id = ?")
    .bind(source, externalId)
    .first<{ id: string }>();

  return { id: existing?.id ?? id, inserted: false };
}

/** Epoch seconds or milliseconds → ISO; out-of-range values keep the SMS with no timestamp instead of a 5xx retry loop. */
function epochToIso(value: number): string | null {
  const date = new Date(Math.abs(value) > 1e12 ? value : value * 1000);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
}

export async function stageSmsPayload(db: LedgerDatabase, rawPayload: unknown): Promise<StagedRawEvent> {
  if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
    throw new ApiError(400, "SMS payload must be a JSON object.");
  }
  const data = rawPayload as Record<string, unknown>;
  const textCandidate = [data.text, data.message, data.body, data.content].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  if (!textCandidate) {
    throw new ApiError(400, "SMS payload must include text, message, body, or content.");
  }

  const sender = [data.from, data.sender, data.phone].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  const subject = [data.subject, data.title].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  const rawTimestamp = [data.occurredAt, data.receivedAt, data.timestamp, data.time].find(
    (v) => typeof v === "string" || typeof v === "number",
  );
  const occurredAt =
    typeof rawTimestamp === "number"
      ? epochToIso(rawTimestamp)
      : typeof rawTimestamp === "string"
        ? rawTimestamp.trim()
        : null;

  const explicitId = [data.externalId, data.id].find(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  const externalId =
    explicitId ??
    createHash("sha256")
      .update(`${sender ?? ""}|${occurredAt ?? ""}|${textCandidate.trim()}`)
      .digest("hex");

  const metadata: Record<string, unknown> = {};
  if (typeof data.sim === "string" || typeof data.sim === "number") metadata.sim = data.sim;
  if (typeof data.device === "string") metadata.device = data.device;

  return stageRawEvent(db, {
    source: "sms",
    externalId,
    occurredAt,
    sender: sender ?? null,
    subject: subject ?? null,
    bodyText: textCandidate.trim(),
    metadata: Object.keys(metadata).length > 0 ? metadata : null,
  });
}

export async function listRawEvents(db: LedgerDatabase, rawQuery: unknown): Promise<RawIngestListPage> {
  const query = rawIngestListQuerySchema.parse(rawQuery ?? {});
  const conditions = ["status = ?"];
  const params: unknown[] = [query.status];

  if (query.source) {
    conditions.push("source = ?");
    params.push(query.source);
  }
  if (query.cursor) {
    const after = decodeCursor(query.cursor);
    conditions.push("(received_at > ? OR (received_at = ? AND id > ?))");
    params.push(after.receivedAt, after.receivedAt, after.id);
  }

  params.push(query.limit + 1);
  const { results } = await db
    .prepare(
      `SELECT id, source, external_id, received_at, occurred_at, sender, subject, body_text, metadata_json, status, processed_at, inbox_ids_json
       FROM raw_ingest_events
       WHERE ${conditions.join(" AND ")}
       ORDER BY received_at ASC, id ASC
       LIMIT ?`,
    )
    .bind(...params)
    .all<RawIngestRow>();

  const hasMore = results.length > query.limit;
  const pageRows = hasMore ? results.slice(0, query.limit) : results;
  const events: RawIngestEventItem[] = pageRows.map((row) => ({
    id: row.id,
    source: row.source,
    externalId: row.external_id,
    receivedAt: row.received_at,
    occurredAt: row.occurred_at,
    sender: row.sender,
    subject: row.subject,
    bodyText: row.body_text,
    metadata: parseJsonObject(row.metadata_json),
    status: row.status,
    processedAt: row.processed_at,
    inboxIds: parseJsonStringArray(row.inbox_ids_json),
  }));

  const last = pageRows.at(-1);
  return {
    events,
    nextCursor: hasMore && last ? encodeCursor(last.received_at, last.id) : null,
  };
}

export async function ackRawEvents(db: LedgerDatabase, rawInput: unknown): Promise<RawIngestAckResult> {
  const input = rawIngestAckSchema.parse(rawInput);
  const now = new Date().toISOString();
  const statements = input.items.map((item) =>
    db
      .prepare(
        `UPDATE raw_ingest_events
         SET status = ?, processed_at = ?, inbox_ids_json = COALESCE(?, inbox_ids_json)
         WHERE id = ?
         RETURNING id`,
      )
      .bind(item.status, now, item.inboxIds ? JSON.stringify(item.inboxIds) : null, item.id),
  );
  const results = await db.batch<{ id: string }>(statements);
  const updatedIds = new Set(results.flatMap((r) => r.results.map((row) => row.id)));
  const missingIds = input.items.map((i) => i.id).filter((id) => !updatedIds.has(id));
  return { updated: updatedIds.size, missingIds };
}

export async function pruneRawEvents(db: LedgerDatabase, olderThanIso: string): Promise<number> {
  const res = await db
    .prepare(
      `DELETE FROM raw_ingest_events
       WHERE status IN ('processed', 'ignored')
         AND processed_at IS NOT NULL
         AND processed_at < ?`,
    )
    .bind(olderThanIso)
    .run();
  return res.meta.changes;
}
