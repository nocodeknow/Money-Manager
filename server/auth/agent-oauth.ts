import { oauthProvider, getOAuthProviderApi } from "@better-auth/oauth-provider";
import { createAuthEndpoint } from "better-auth/api";
import { z } from "zod/v4";

export const INBOX_SCOPE = "inbox:submit";
export const TRANSACTIONS_READ_SCOPE = "transactions:read";
export const CONSENT_PATH = "/connect/agent";
export const googleRedirect = (value: string) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      [
        "oauth-redirect.googleusercontent.com",
        "oauth-redirect-sandbox.googleusercontent.com",
        "oauth-redirect-test.googleusercontent.com",
      ].includes(url.hostname) &&
      /^\/(r|a)\/.+/.test(url.pathname)
    );
  } catch {
    return false;
  }
};
export function agentOAuthPlugins(baseURL: string) {
  const resource = `${baseURL}/api/agent/mcp`;
  const options = {
    loginPage: CONSENT_PATH,
    consentPage: CONSENT_PATH,
    disableJwtPlugin: true,
    scopes: [INBOX_SCOPE, TRANSACTIONS_READ_SCOPE, "offline_access"],
    grantTypes: ["authorization_code", "refresh_token"] as ("authorization_code" | "refresh_token")[],
    resources: [
      { identifier: resource, allowedScopes: [INBOX_SCOPE, TRANSACTIONS_READ_SCOPE, "offline_access"] },
    ],
    // Keep the configured scope policy current for resources seeded by older releases.
    // Merge preserves unrelated stored policy (TTLs, disabled status, signing settings).
    resourceSeedMode: "merge" as const,
    clientRegistrationDefaultResources: [resource],
    clientRegistrationDefaultScopes: [INBOX_SCOPE, TRANSACTIONS_READ_SCOPE, "offline_access"],
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationRequirePKCE: true,
    validateRedirectUri: (uri: string, registered: readonly string[], exact: boolean) =>
      exact && registered.includes(uri) && googleRedirect(uri),
    accessTokenExpiresIn: 3600,
    refreshTokenExpiresIn: 90 * 24 * 3600,
    clientPrivileges: async () => false,
    resourcePrivileges: async () => false,
  };
  return [
    oauthProvider(options),
    {
      id: "inbox-resource-verifier",
      endpoints: {
        verifyInboxAccessToken: createAuthEndpoint(
          "/inbox-internal-token",
          {
            method: "POST",
            serverOnly: true,
            body: z.object({ token: z.string() }),
          },
          async (ctx) => getOAuthProviderApi(ctx, options).requireActiveAccessToken(ctx.body.token),
        ),
      },
    },
  ] as const;
}
