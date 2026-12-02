import { hashPassword } from "better-auth/crypto";
import { clientWriteSchema, type ClientSettings, type PortalStatement } from "../../shared/portal";
import { ApiError } from "./errors";

export async function tokenHash(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("");
}
export async function clientIdentity(db: D1Database, email: string, method?: "google" | "password") {
  return db
    .prepare(
      `SELECT id FROM portal_clients WHERE email = ? AND enabled = 1
    ${method === "google" ? "AND google_enabled = 1" : method === "password" ? "AND password_enabled = 1" : ""}`,
    )
    .bind(email.trim().toLowerCase())
    .first<{ id: string }>();
}
export async function clientSettings(db: D1Database): Promise<ClientSettings> {
  const [clients, grants, ledgers] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT p.*, u.id IS NOT NULL AS registered, COALESCE(u.passwordSet, 0) AS password_set
      FROM portal_clients p LEFT JOIN auth_user u ON lower(u.email) = p.email ORDER BY p.name, p.id`),
    db.prepare("SELECT client_id, ledger_id FROM portal_grants"),
    db.prepare("SELECT id, name FROM ledgers WHERE kind = 'person' ORDER BY name"),
  ]);
  return {
    clients: clients.results.map((p) => ({
      id: String(p.id),
      email: String(p.email),
      name: String(p.name),
      enabled: !!p.enabled,
      googleEnabled: !!p.google_enabled,
      passwordEnabled: !!p.password_enabled,
      registered: !!p.registered,
      passwordSet: !!p.password_set,
      inviteExpiresAt: p.invite_expires_at as string | null,
      ledgerIds: grants.results.filter((g) => g.client_id === p.id).map((g) => String(g.ledger_id)),
    })),
    ledgers: ledgers.results as { id: string; name: string }[],
  };
}
export async function saveClient(
  db: D1Database,
  id: string,
  input: unknown,
  owners: ReadonlySet<string>,
  create: boolean,
) {
  const value = clientWriteSchema.parse(input);
  if (owners.has(value.email)) throw new ApiError(400, "The admin account cannot be a client.");
  const existing = await db
    .prepare("SELECT email FROM portal_clients WHERE id = ?")
    .bind(id)
    .first<{ email: string }>();
  if (!create && !existing) throw new ApiError(404, "Client not found.");
  if (existing && existing.email !== value.email)
    throw new ApiError(400, "Create a new client to change the email address.");
  const duplicate = await db
    .prepare("SELECT id FROM portal_clients WHERE email = ? AND id <> ?")
    .bind(value.email, id)
    .first();
  if (duplicate) throw new ApiError(409, "This email already has client access.");
  const ledgerIds = JSON.stringify(value.ledgerIds);
  const assigned = await db
    .prepare(
      "SELECT COUNT(*) AS count FROM ledgers WHERE kind = 'person' AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(ledgerIds)
    .first<{ count: number }>();
  if (assigned?.count !== value.ledgerIds.length)
    throw new ApiError(400, "Only people ledgers can be assigned to clients.");
  await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `INSERT INTO portal_clients(id,email,name,enabled,google_enabled,password_enabled,created_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, enabled=excluded.enabled, google_enabled=excluded.google_enabled,
      password_enabled=excluded.password_enabled,
      invite_hash=CASE WHEN excluded.enabled=1 AND excluded.password_enabled=1 THEN portal_clients.invite_hash ELSE NULL END,
      invite_expires_at=CASE WHEN excluded.enabled=1 AND excluded.password_enabled=1 THEN portal_clients.invite_expires_at ELSE NULL END`,
      )
      .bind(
        id,
        value.email,
        value.name,
        Number(value.enabled),
        Number(value.googleEnabled),
        Number(value.passwordEnabled),
        new Date().toISOString(),
      ),
    db.prepare("DELETE FROM portal_grants WHERE client_id = ?").bind(id),
    db
      .prepare("INSERT INTO portal_grants(client_id,ledger_id) SELECT ?,value FROM json_each(?)")
      .bind(id, ledgerIds),
    db
      .prepare("DELETE FROM auth_session WHERE userId IN (SELECT id FROM auth_user WHERE lower(email) = ?)")
      .bind(value.email),
  ]);
}
export async function revokeClientSessions(db: D1Database, id: string) {
  await db
    .prepare(
      `DELETE FROM auth_session WHERE userId IN (SELECT u.id FROM auth_user u JOIN portal_clients p ON lower(u.email) = p.email WHERE p.id = ?)`,
    )
    .bind(id)
    .run();
}
export async function createClientInvite(db: D1Database, id: string) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const result = await db
    .prepare(
      `UPDATE portal_clients SET invite_hash = ?, invite_expires_at = ? WHERE id = ? AND enabled = 1 AND password_enabled = 1`,
    )
    .bind(await tokenHash(token), expiresAt, id)
    .run();
  if (!result.meta.changes) throw new ApiError(400, "Enable this client and password sign-in first.");
  return { token, expiresAt };
}
export async function redeemClientInvite(
  db: D1Database,
  token: string,
  password: string,
  owners: ReadonlySet<string>,
) {
  if (!/^[a-f0-9]{64}$/.test(token) || password.length < 12 || password.length > 128) {
    throw new ApiError(400, "This invitation is invalid or expired. Ask the admin for a new link.");
  }
  const [hash, passwordHash] = await Promise.all([tokenHash(token), hashPassword(password)]);
  const now = new Date().toISOString();
  const client = await db
    .prepare(
      `SELECT id,email,name FROM portal_clients WHERE invite_hash = ? AND invite_expires_at > ? AND enabled = 1 AND password_enabled = 1`,
    )
    .bind(hash, now)
    .first<{ id: string; email: string; name: string }>();
  if (!client || owners.has(client.email))
    throw new ApiError(400, "This invitation is invalid or expired. Ask the admin for a new link.");
  const redemption = crypto.randomUUID();
  // A single D1 transaction claims the invitation and gates every credential mutation on that claim.
  // Concurrent redemption, revocation or replacement cannot reuse a token or partially change an account.
  const gate = "EXISTS (SELECT 1 FROM portal_redemptions WHERE id = ?)";
  const result = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `INSERT INTO portal_redemptions(id,token_hash,client_id,redeemed_at)
      SELECT ?,?,id,? FROM portal_clients WHERE id=? AND invite_hash=? AND invite_expires_at > ? AND enabled=1 AND password_enabled=1`,
      )
      .bind(redemption, hash, now, client.id, hash, now),
    db
      .prepare(
        `INSERT INTO auth_user(id,name,email,emailVerified,createdAt,updatedAt)
      SELECT ?,?,?,1,?,? WHERE ${gate} AND NOT EXISTS (SELECT 1 FROM auth_user WHERE lower(email)=?)`,
      )
      .bind(crypto.randomUUID(), client.name, client.email, now, now, redemption, client.email),
    db
      .prepare(
        `DELETE FROM auth_account WHERE providerId='credential' AND userId IN (SELECT id FROM auth_user WHERE lower(email)=?) AND ${gate}`,
      )
      .bind(client.email, redemption),
    db
      .prepare(
        `INSERT INTO auth_account(id,accountId,providerId,userId,password,createdAt,updatedAt)
      SELECT ?,id,'credential',id,?,?,? FROM auth_user WHERE lower(email)=? AND ${gate}`,
      )
      .bind(crypto.randomUUID(), passwordHash, now, now, client.email, redemption),
    db
      .prepare(`UPDATE auth_user SET emailVerified=1, updatedAt=? WHERE lower(email)=? AND ${gate}`)
      .bind(now, client.email, redemption),
    db
      .prepare(
        `DELETE FROM auth_session WHERE userId IN (SELECT id FROM auth_user WHERE lower(email)=?) AND ${gate}`,
      )
      .bind(client.email, redemption),
    db
      .prepare(`UPDATE portal_clients SET invite_hash=NULL,invite_expires_at=NULL WHERE id=? AND ${gate}`)
      .bind(client.id, redemption),
  ]);
  if (!result[0].meta.changes)
    throw new ApiError(400, "This invitation is invalid or expired. Ask the admin for a new link.");
}
export async function clientStatements(db: D1Database, email: string): Promise<PortalStatement[]> {
  // Only assigned person rows and their own journal lines are selected. The owner has authorized
  // clients to see descriptions on those transactions. Notes, counterparties, account metadata,
  // and other parties' split amounts remain excluded.
  const results = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT l.id,l.name,l.opened_on,l.opening_balance_paise FROM ledgers l
      JOIN portal_grants g ON g.ledger_id=l.id JOIN portal_clients p ON p.id=g.client_id
      WHERE p.email=? AND p.enabled=1 AND l.kind='person' ORDER BY l.name,l.id`,
      )
      .bind(email),
    db
      .prepare(
        `SELECT j.ledger_id,t.id,t.date,t.description,j.debit_paise,j.credit_paise FROM journal_lines j
      JOIN transactions t ON t.id=j.transaction_id JOIN portal_grants g ON g.ledger_id=j.ledger_id
      JOIN portal_clients p ON p.id=g.client_id JOIN ledgers l ON l.id=j.ledger_id
      WHERE p.email=? AND p.enabled=1 AND l.kind='person' AND t.posted=1 ORDER BY t.date,t.id,j.position`,
      )
      .bind(email),
  ]);
  return results[0].results.map((ledger) => {
    let balance = Number(ledger.opening_balance_paise);
    const entries = results[1].results
      .filter((r) => r.ledger_id === ledger.id)
      .map((r) => {
        balance += Number(r.debit_paise) - Number(r.credit_paise);
        return {
          id: String(r.id),
          date: String(r.date),
          description: String(r.description),
          debit: Number(r.debit_paise) / 100,
          credit: Number(r.credit_paise) / 100,
          balance: balance / 100,
        };
      });
    return {
      id: String(ledger.id),
      name: String(ledger.name),
      openedOn: String(ledger.opened_on),
      openingBalance: Number(ledger.opening_balance_paise) / 100,
      closingBalance: balance / 100,
      entries,
    };
  });
}
