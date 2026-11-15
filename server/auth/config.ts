import { agentOAuthPlugins } from "./agent-oauth";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";

export type AuthSettings = {
  baseURL: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
  approvedEmails: ReadonlySet<string>;
};

export function readAuthSettings(env: {
  BETTER_AUTH_URL?: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  AUTH_ALLOWED_EMAILS?: string;
}): AuthSettings | null {
  const emails = (env.AUTH_ALLOWED_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase());
  if (
    !env.BETTER_AUTH_URL ||
    !env.BETTER_AUTH_SECRET ||
    env.BETTER_AUTH_SECRET.length < 32 ||
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !emails.length ||
    emails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  )
    return null;
  try {
    const url = new URL(env.BETTER_AUTH_URL);
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (
      (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return {
      baseURL: url.origin,
      secret: env.BETTER_AUTH_SECRET,
      googleClientId: env.GOOGLE_CLIENT_ID,
      googleClientSecret: env.GOOGLE_CLIENT_SECRET,
      approvedEmails: new Set(emails),
    };
  } catch {
    return null;
  }
}

export function approvedIdentity(settings: AuthSettings, user: { email: string; emailVerified: boolean }) {
  return user.emailVerified === true && settings.approvedEmails.has(user.email.trim().toLowerCase());
}

/** Request-local auth instance; native D1 queries, without a separate auth service. */
export function createMoneyManagerAuth(
  database: BetterAuthOptions["database"],
  settings: AuthSettings,
  agentOAuthEnabled = true,
  clientAllowed: (email: string, method?: "google" | "password") => Promise<boolean> = async () => false,
) {
  return betterAuth({
    appName: "Money Manager",
    plugins: [...(agentOAuthEnabled ? agentOAuthPlugins(settings.baseURL) : [])],
    baseURL: settings.baseURL,
    basePath: "/api/auth",
    secret: settings.secret,
    database,
    trustedOrigins: [settings.baseURL],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    socialProviders: {
      google: {
        clientId: settings.googleClientId,
        clientSecret: settings.googleClientSecret,
        prompt: "select_account",
        accessType: "online",
        includeGrantedScopes: false,
      },
    },
    user: {
      modelName: "auth_user",
      additionalFields: {
        passwordSet: { type: "boolean", required: true, defaultValue: false, input: false },
      },
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
      validateUserInfo: async ({ user, source }) => {
        if (
          source.method !== "oauth" ||
          source.oauth?.providerId !== "google" ||
          typeof user.email !== "string" ||
          user.emailVerified !== true ||
          !(
            settings.approvedEmails.has(user.email.trim().toLowerCase()) ||
            (await clientAllowed(user.email, "google"))
          )
        )
          return {
            error: "access_denied",
            errorDescription: "This account is not approved for Money Manager.",
          };
      },
    },
    session: {
      modelName: "auth_session",
      expiresIn: 7 * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      cookieCache: { enabled: true, maxAge: 60, strategy: "compact", refreshCache: false },
    },
    account: {
      modelName: "auth_account",
      accountLinking: { enabled: true, trustedProviders: ["google"] },
      encryptOAuthTokens: true,
      storeAccountCookie: false,
    },
    verification: { modelName: "auth_verification" },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "auth_rate_limit",
      window: 60,
      max: 30,
      customRules: {
        "/sign-in/social": { window: 60, max: 10 },
        "/sign-in/email": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "money-manager",
      useSecureCookies: settings.baseURL.startsWith("https:"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      // Schema is checked by migration tests, rather than introspected on each invocation.
      database: { joins: true, validateSchema: false },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const user = await context?.context.internalAdapter.findUserById(session.userId);
            if (
              !user ||
              !user.emailVerified ||
              !(
                approvedIdentity(settings, user) ||
                (await clientAllowed(user.email, context?.path === "/sign-in/email" ? "password" : "google"))
              )
            )
              throw new APIError("FORBIDDEN", { message: "This account is not approved for Money Manager." });
          },
        },
      },
    },
    onAPIError: {
      errorURL: `${settings.baseURL}/sign-in`,
      onError: () => {
        console.error(JSON.stringify({ event: "auth_request_failed" }));
      },
    },
    logger: { disabled: true },
    telemetry: { enabled: false },
  });
}
