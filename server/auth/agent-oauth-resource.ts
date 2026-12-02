import { isAPIError } from "better-auth/api";
import { createHash } from "node:crypto";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { createMoneyManagerAuth, AuthSettings } from "./config";
import type { LedgerDatabase } from "../db/sqlite";
import { authorizeAgentCredential } from "../api/agent-import";
import { ApiError } from "../api/errors";
import { googleRedirect, INBOX_SCOPE, TRANSACTIONS_READ_SCOPE } from "./agent-oauth";

type Auth = ReturnType<typeof createMoneyManagerAuth>;
export async function verifiedConsent(raw: string, auth: Auth) {
  const params = new URLSearchParams(raw);
  const signed = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
  const query = new URLSearchParams([...params].filter(([key]) => signed.has(key))).toString();
  if (!(await verifyOAuthQueryParams(query, (await auth.$context).secret)))
    throw new ApiError(400, "This connection request expired or was changed. Start again from Gemini.");
  const verified = new URLSearchParams(query);
  if (!googleRedirect(verified.get("redirect_uri") ?? ""))
    throw new ApiError(400, "This callback is not a supported Gemini address.");
  return verified;
}
export function deriveOAuthCredentialId(clientId: string, userId: string): string {
  const hex = createHash("sha256")
    .update(JSON.stringify([clientId, userId]))
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function authenticateOAuthAgent(
  request: Request,
  db: LedgerDatabase,
  auth: Auth,
  settings: AuthSettings,
) {
  const token = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token) throw new ApiError(401, "Connect Gemini to Money Manager to continue.");
  let payload;
  try {
    payload = await auth.api.verifyInboxAccessToken({ body: { token } });
  } catch (error) {
    if (isAPIError(error)) throw new ApiError(401, "This connection token is invalid or expired.");
    throw error;
  }
  const resource = `${settings.baseURL}/api/agent/mcp`;
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (
    !audience.includes(resource) ||
    typeof payload.scope !== "string" ||
    !payload.scope.split(" ").includes(INBOX_SCOPE) ||
    typeof payload.sub !== "string" ||
    typeof payload.client_id !== "string"
  )
    throw new ApiError(403, "This connection does not have Inbox submission permission.");
  const user = await db
    .prepare("SELECT email, emailVerified FROM auth_user WHERE id = ?")
    .bind(payload.sub)
    .first<{ email: string; emailVerified: number }>();
  if (!user?.emailVerified || !settings.approvedEmails.has(user.email.toLowerCase()))
    throw new ApiError(401, "This owner is no longer approved.");
  // Stable mapping keeps Settings revocation effective across token refreshes, without storing access tokens.
  const id = deriveOAuthCredentialId(payload.client_id, payload.sub);
  await db
    .prepare(
      `INSERT OR IGNORE INTO agent_import_credentials (id,name,token_hash,owner_email,created_at)
    SELECT ?, 'Gemini connection', ?, ?, ? WHERE (SELECT count(*) FROM agent_import_credentials WHERE revoked_at IS NULL) < 10`,
    )
    .bind(
      id,
      createHash("sha256").update(crypto.randomUUID()).digest("hex"),
      user.email,
      new Date().toISOString(),
    )
    .run();
  return {
    credentialId: await authorizeAgentCredential(db, id, settings.approvedEmails),
    canReadTransactions: payload.scope.split(" ").includes(TRANSACTIONS_READ_SCOPE),
  };
}
