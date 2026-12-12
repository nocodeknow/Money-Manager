import type { AuthSettings, createMoneyManagerAuth } from "./config";

type Identity = { email: string; emailVerified: boolean };
export type ClientEligibility = (email: string, method?: "google" | "password") => Promise<boolean>;

export function approvedIdentity(settings: AuthSettings, user: Identity) {
  return user.emailVerified === true && settings.approvedEmails.has(user.email.trim().toLowerCase());
}

/** Sign-in method eligibility is distinct from access by an existing session. */
export function createIdentityPolicy(settings: AuthSettings, clientAllowed: ClientEligibility) {
  return {
    isOwner: (user: Identity) => approvedIdentity(settings, user),
    async allows(user: Identity, method?: "google" | "password") {
      return (
        user.emailVerified === true &&
        (approvedIdentity(settings, user) || (await clientAllowed(user.email, method)))
      );
    },
  };
}

type SessionRequirement = "status" | "portal" | "password-enrollment" | "owner" | "ledger";

/** Request-local policy: callers name the purpose, never choose cache/client flags. */
export function createSessionAccess(
  auth: ReturnType<typeof createMoneyManagerAuth>,
  policy: ReturnType<typeof createIdentityPolicy>,
  request: Request,
  appendCookie: (cookie: string) => void,
) {
  // Every ledger GET returns financial data (raw bank SMS/email bodies included), so none may be
  // served from the 60-second cookie cache after a session is revoked.
  const sensitiveLedgerReads = new Set([
    "/api/backup",
    "/api/snapshot",
    "/api/transaction-history",
    "/api/checkpoints",
    "/api/inbox",
    "/api/inbox/pending-raw",
  ]);
  return async (requirement: SessionRequirement) => {
    const fresh =
      requirement !== "status" &&
      (requirement !== "ledger" ||
        !["GET", "HEAD"].includes(request.method) ||
        sensitiveLedgerReads.has(new URL(request.url).pathname));
    const read = (fresh: boolean) =>
      auth.api.getSession({
        headers: request.headers,
        query: { disableCookieCache: fresh },
        returnHeaders: true,
      });
    let result = await read(fresh);
    // A cached owner read is allowed; client assignment/session access is always live.
    if (!fresh && requirement === "status" && result.response && !policy.isOwner(result.response.user))
      result = await read(true);
    for (const cookie of result.headers.getSetCookie()) appendCookie(cookie);
    const session = result.response;
    if (!session) return null;
    if (requirement === "owner" || requirement === "ledger")
      return policy.isOwner(session.user) ? session : null;
    return (await policy.allows(session.user, requirement === "password-enrollment" ? "password" : undefined))
      ? session
      : null;
  };
}
