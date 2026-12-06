import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod/v4";
import {
  agentSubmissionSchema,
  agentCredentialWriteSchema,
  type AgentSettings,
  type AgentReceipt,
} from "../../shared/agent-import";
import { toPaise } from "../../shared/money";
import type { LedgerDatabase } from "../db/sqlite";
import { ApiError } from "./errors";
import { prepareInboxRows } from "./inbox";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const credentialColumns = "id, name, created_at AS createdAt, last_used_at AS lastUsedAt";
export async function getAgentSettings(db: LedgerDatabase): Promise<AgentSettings> {
  const state = await db
    .prepare(
      `SELECT enabled, last_checked_at AS lastCheckedAt,
    last_import_at AS lastImportAt, last_error AS lastError FROM agent_import_state WHERE id = 1`,
    )
    .first<{
      enabled: number;
      lastCheckedAt: string | null;
      lastImportAt: string | null;
      lastError: string | null;
    }>();
  if (!state) throw new Error("Agent import settings are missing.");
  const credentials = await db
    .prepare(
      `SELECT ${credentialColumns} FROM agent_import_credentials
    WHERE revoked_at IS NULL ORDER BY created_at, id`,
    )
    .all<AgentSettings["credentials"][number]>();
  return { ...state, enabled: Boolean(state.enabled), credentials: credentials.results };
}
export async function setAgentEnabled(db: LedgerDatabase, enabled: boolean) {
  await db.prepare("UPDATE agent_import_state SET enabled = ? WHERE id = 1").bind(enabled).run();
  return getAgentSettings(db);
}
export async function createAgentCredential(db: LedgerDatabase, body: unknown, ownerEmail: string) {
  const { name } = agentCredentialWriteSchema.parse(body);
  const id = crypto.randomUUID();
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const token = `mmi_${id}.${secret}`;
  const createdAt = new Date().toISOString();
  const result = await db
    .prepare(
      `INSERT INTO agent_import_credentials
    (id, name, token_hash, owner_email, created_at)
    SELECT ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM agent_import_credentials WHERE revoked_at IS NULL) < 10`,
    )
    .bind(id, name, hash(token), ownerEmail, createdAt)
    .run();
  if (!result.meta.changes)
    throw new ApiError(400, "Revoke an unused agent credential before creating another (maximum 10).");
  return { credential: { id, name, createdAt, lastUsedAt: null }, token };
}
export async function revokeAgentCredential(db: LedgerDatabase, id: string) {
  z.string().uuid().parse(id);
  await db
    .prepare("UPDATE agent_import_credentials SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(new Date().toISOString(), id)
    .run();
}

/** Only the dedicated cloud agent routes use this credential. Browser routes never accept it. */
export async function authenticateAgent(
  db: LedgerDatabase,
  authorization: string | undefined,
  approvedEmails: ReadonlySet<string>,
) {
  const match = /^Bearer (mmi_([0-9a-f-]{36})\.[0-9a-f]{64})$/.exec(authorization ?? "");
  if (!match) throw new ApiError(401, "Provide a valid agent credential.");
  const row = await db
    .prepare(
      `SELECT token_hash, owner_email FROM agent_import_credentials
    WHERE id = ? AND revoked_at IS NULL`,
    )
    .bind(match[2])
    .first<{ token_hash: string; owner_email: string }>();
  // Compare fixed-size digests, including for unknown IDs. No stored credential is returned or logged.
  const actual = Buffer.from(hash(match[1]), "hex");
  const expected = Buffer.from(row?.token_hash ?? "0".repeat(64), "hex");
  if (!timingSafeEqual(actual, expected) || !row || !approvedEmails.has(row.owner_email.toLowerCase()))
    throw new ApiError(401, "Provide a valid agent credential.");
  return authorizeAgentCredential(db, match[2], approvedEmails);
}

export async function authorizeAgentCredential(
  db: LedgerDatabase,
  id: string,
  approvedEmails: ReadonlySet<string>,
) {
  const credential = await db
    .prepare("SELECT owner_email FROM agent_import_credentials WHERE id = ? AND revoked_at IS NULL")
    .bind(id)
    .first<{ owner_email: string }>();
  if (!credential || !approvedEmails.has(credential.owner_email.toLowerCase()))
    throw new ApiError(401, "Agent connection is no longer authorized.");
  const enabled = await db
    .prepare("SELECT enabled FROM agent_import_state WHERE id = 1")
    .first<number>("enabled");
  if (!enabled) throw new ApiError(403, "Agent imports are paused in Settings.");
  const window = Math.floor(Date.now() / 60_000);
  const result = await db
    .prepare(
      `UPDATE agent_import_credentials SET
    rate_count = CASE WHEN rate_window = ? THEN rate_count + 1 ELSE 1 END, rate_window = ?
    WHERE id = ? AND revoked_at IS NULL AND (rate_window != ? OR rate_count < 30)`,
    )
    .bind(window, window, id, window)
    .run();
  if (!result.meta.changes) throw new ApiError(429, "Agent request limit reached. Retry after one minute.");
  return id;
}

export interface LiveClassificationDelivery {
  rawId: string;
  lease: string;
  version: number;
}

export class ReviewStateConflict extends ApiError {
  constructor() {
    super(
      409,
      "Ledger or Inbox changed after comparison. Read both lists again and retry unresolved entries with the same IDs.",
    );
  }
}

export const liveClassificationGuard = `
  EXISTS (SELECT 1 FROM live_classification_settings WHERE id = 1 AND enabled = 1 AND version = ?)
  AND EXISTS (SELECT 1 FROM agent_import_state WHERE id = 1 AND enabled = 1)
  AND EXISTS (SELECT 1 FROM raw_ingest_events WHERE id = ? AND status = 'pending' AND classifier_lease = ?)`;

/**
 * One transaction persists delivery identities and pending entries. Retries survive review and clearing.
 * Agent routes pass a credential ID. Only the Worker supplies the internal delivery context.
 */
export async function importAgentInbox(
  db: LedgerDatabase,
  delivery: string | LiveClassificationDelivery,
  body: unknown,
  requireReviewed = false,
): Promise<AgentReceipt> {
  const parsed = agentSubmissionSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, `${parsed.error.issues[0]?.message} Nothing was imported.`);
  const { source, entries } = parsed.data;
  const fingerprints = entries.map(({ id: _id, ...entry }) => {
    void _id;
    return hash(
      JSON.stringify({
        date: entry.date,
        amountPaise: toPaise(entry.amount),
        account: entry.account,
        direction: entry.direction,
        narration: entry.narration,
        ...(entry.bankReference ? { bankReference: entry.bankReference } : {}),
      }),
    );
  });
  const ids = JSON.stringify(entries.map((entry) => entry.id));
  const existing = await db
    .prepare(
      `SELECT source_id, fingerprint, inbox_id FROM agent_inbox_receipts
    WHERE source = ? AND source_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(source, ids)
    .all<{ source_id: string; fingerprint: string; inbox_id: string }>();
  const prior = new Map(existing.results.map((row) => [row.source_id, row]));
  for (let i = 0; i < entries.length; i++) {
    const receipt = prior.get(entries[i].id);
    if (receipt && receipt.fingerprint !== fingerprints[i])
      throw new ApiError(
        409,
        "A source ID was already received with different contents. Nothing was imported. Review the conflict; do not change its ID to bypass it.",
      );
  }
  // Already-received entries remain safe to retry even if their account was since archived/deleted.
  const fresh = entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => !prior.has(entry.id));
  if (requireReviewed && fresh.length > 0 && !parsed.data.reviewed)
    throw new ApiError(400, "Include reviewed comparison state before staging new entries.");
  const rows = fresh.length
    ? await prepareInboxRows(db, {
        version: 1,
        entries: fresh.map(({ entry: { id: _id, ...entry } }) => {
          void _id;
          return entry;
        }),
      })
    : [];
  const owner = crypto.randomUUID();
  const now = new Date().toISOString();
  const input = JSON.stringify(
    fresh.map(({ entry, index }, rowIndex) => ({
      sourceId: entry.id,
      fingerprint: fingerprints[index],
      eventKey: entry.bankReference
        ? hash(
            JSON.stringify([
              rows[rowIndex].accountId,
              entry.direction,
              entry.bankReference.trim().toUpperCase(),
            ]),
          )
        : null,
      eventFingerprint: entry.bankReference
        ? hash(
            JSON.stringify([
              rows[rowIndex].accountId,
              entry.direction,
              entry.date,
              rows[rowIndex].amountPaise,
            ]),
          )
        : null,
      ...rows[rowIndex],
    })),
  );
  const live = typeof delivery === "string" ? null : delivery;
  const authorization = live
    ? liveClassificationGuard
    : `EXISTS (SELECT 1 FROM agent_import_credentials WHERE id = ? AND revoked_at IS NULL)
       AND EXISTS (SELECT 1 FROM agent_import_state WHERE id = 1 AND enabled = 1)`;
  const authorizationParams = live ? [live.version, live.rawId, live.lease] : [delivery];
  let results;
  try {
    results = await db.batch([
      live
        ? db.prepare(`SELECT 1 WHERE ${authorization}`).bind(...authorizationParams)
        : db
            .prepare(
              `UPDATE agent_import_credentials SET last_used_at = ? WHERE id = ? AND revoked_at IS NULL
               AND EXISTS (SELECT 1 FROM agent_import_state WHERE id = 1 AND enabled = 1)`,
            )
            .bind(now, delivery),
      // Validate the agent's comparison in the same transaction as its delivery.
      // Exact source-ID retries remain safe even after the comparison has changed.
      db
        .prepare(
          `INSERT INTO inbox_read_state(id,revision)
        SELECT 2,0 WHERE ?=1 AND (
          (SELECT revision FROM ledger_state WHERE id=1)!=? OR
          (SELECT revision FROM inbox_read_state WHERE id=1)!=? OR
          (SELECT MAX(date) FROM reconciliation_checkpoints WHERE invalidated_at IS NULL) IS NOT ?)`,
        )
        .bind(
          fresh.length > 0 && parsed.data.reviewed ? 1 : 0,
          parsed.data.reviewed?.revision ?? 0,
          parsed.data.reviewed?.inboxRevision ?? 0,
          parsed.data.reviewed?.checkpointDate ?? null,
        ),
      db
        .prepare(
          `INSERT INTO agent_inbox_receipts (source, source_id, fingerprint, inbox_id, owner, received_at, event_key, event_fingerprint, bank_reference)
        SELECT ?, json_extract(value, '$.sourceId'), json_extract(value, '$.fingerprint'),
          json_extract(value, '$.id'), ?, ?, json_extract(value,'$.eventKey'), json_extract(value,'$.eventFingerprint'), json_extract(value,'$.bankReference') FROM json_each(?)
        WHERE ${authorization}
        ON CONFLICT(event_key) DO NOTHING
        ON CONFLICT(source, source_id) DO UPDATE SET fingerprint = excluded.fingerprint`,
        )
        .bind(source, owner, now, input, ...authorizationParams),
      db
        .prepare(
          `INSERT INTO agent_inbox_receipts (source,source_id,fingerprint,inbox_id,owner,received_at,bank_reference)
        SELECT ?,json_extract(j.value,'$.sourceId'),json_extract(j.value,'$.fingerprint'),r.inbox_id,?,?,json_extract(j.value,'$.bankReference')
        FROM json_each(?) j JOIN agent_inbox_receipts r ON r.event_key=json_extract(j.value,'$.eventKey')
        WHERE ${authorization}
        ON CONFLICT(source,source_id) DO UPDATE SET fingerprint=excluded.fingerprint`,
        )
        .bind(source, `alias_${owner}`, now, input, ...authorizationParams),
      db
        .prepare(
          `INSERT INTO inbox_entries (id, date, amount_paise, account_id, direction, narration_hint, received_at, bank_reference)
        SELECT json_extract(j.value, '$.id'), json_extract(j.value, '$.date'), json_extract(j.value, '$.amountPaise'),
          json_extract(j.value, '$.accountId'), json_extract(j.value, '$.direction'), json_extract(j.value, '$.narrationHint'), ?, json_extract(j.value, '$.bankReference')
        FROM json_each(?) j JOIN agent_inbox_receipts r ON r.source = ? AND r.source_id = json_extract(j.value, '$.sourceId')
        WHERE r.owner = ?`,
        )
        .bind(now, input, source, owner),
      live
        ? db
            .prepare(
              `UPDATE raw_ingest_events SET
                status = CASE WHEN EXISTS (
                  SELECT 1 FROM agent_inbox_receipts WHERE source = ? AND source_id IN (SELECT value FROM json_each(?)) AND owner = ?
                ) THEN 'processed' ELSE 'ignored' END,
                processed_at = ?, inbox_ids_json = (
                  SELECT json_group_array(inbox_id) FROM agent_inbox_receipts WHERE source = ? AND source_id IN (SELECT value FROM json_each(?))
                )
              WHERE id = ? AND ${authorization}`,
            )
            .bind(source, ids, owner, now, source, ids, live.rawId, ...authorizationParams)
        : db
            .prepare(
              `UPDATE agent_import_state SET last_checked_at = ?, last_error = NULL,
                last_import_at = CASE WHEN EXISTS (SELECT 1 FROM agent_inbox_receipts WHERE source = ? AND source_id IN (SELECT value FROM json_each(?)) AND owner = ?) THEN ? ELSE last_import_at END
                WHERE id = 1 AND enabled = 1 AND EXISTS (SELECT 1 FROM agent_import_credentials WHERE id = ? AND revoked_at IS NULL)`,
            )
            .bind(now, source, ids, owner, now, delivery),
      db
        .prepare(
          `SELECT source_id, inbox_id, owner FROM agent_inbox_receipts
        WHERE source = ? AND source_id IN (SELECT value FROM json_each(?))`,
        )
        .bind(source, ids),
    ]);
  } catch (error) {
    if (error instanceof Error && error.message.includes("inbox_read_singleton"))
      throw new ReviewStateConflict();
    if (error instanceof Error && error.message.includes("Agent bank reference conflict"))
      throw new ApiError(
        409,
        "A bank reference was already received with different financial details. Review this conflict; do not invent another reference.",
      );
    if (error instanceof Error && error.message.includes("Agent source ID conflict"))
      throw new ApiError(
        409,
        "A source ID was already received with different contents. Nothing was imported.",
      );
    throw error;
  }
  if (live && !results[5].meta.changes)
    throw new ApiError(409, "Classification was interrupted by a settings change or another delivery.");
  if (!live && !results[0].meta.changes)
    throw new ApiError(403, "Agent imports are paused or this credential was revoked.");
  const receipts = new Map(
    (results[6].results as { source_id: string; inbox_id: string; owner: string }[]).map((row) => [
      row.source_id,
      row,
    ]),
  );
  const responseEntries = entries.map((entry) => {
    const receipt = receipts.get(entry.id);
    if (!receipt) throw new Error("Missing agent delivery receipt.");
    return {
      id: entry.id,
      inboxId: receipt.inbox_id,
      status: receipt.owner === owner ? ("accepted" as const) : ("already_received" as const),
    };
  });
  const imported = responseEntries.filter((entry) => entry.status === "accepted").length;
  return { imported, alreadyReceived: entries.length - imported, receivedAt: now, entries: responseEntries };
}

/** Shared delivery/error reporting for HTTP and MCP adapters. */
export async function deliverAgentInbox(
  db: LedgerDatabase,
  credentialId: string,
  body: unknown,
  requireReviewed = false,
) {
  try {
    if (Buffer.byteLength(JSON.stringify(body) ?? "", "utf8") > 64 * 1024)
      throw new ApiError(400, "Agent batches must be no larger than 64 KiB. Nothing was imported.");
    return await importAgentInbox(db, credentialId, body, requireReviewed);
  } catch (error) {
    try {
      await db
        .prepare("UPDATE agent_import_state SET last_error = ? WHERE id = 1")
        .bind(error instanceof ApiError ? error.message : "An agent import failed. Retry the same batch.")
        .run();
    } catch {
      // Preserve the original failure when recording last_error fails.
    }
    throw error;
  }
}
