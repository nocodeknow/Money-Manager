import { z } from "zod/v4";

export const accessStatusSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("local") }),
  z.object({
    mode: z.literal("cloud"),
    configured: z.boolean(),
    user: z
      .object({
        name: z.string(),
        email: z.string(),
        passwordSet: z.boolean(),
        role: z.enum(["admin", "client"]),
      })
      .nullable(),
  }),
]);
export type AccessStatus = z.infer<typeof accessStatusSchema>;

const appPaths = new Set([
  "/",
  "/portal",
  "/accounts",
  "/transactions",
  "/ledger",
  "/reports",
  "/settings",
  "/inbox",
  "/checkpoints",
  "/components",
  "/api/agent/oauth/consent",
  "/connect/agent",
]);
export function safeReturnTo(value: string | null | undefined) {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    Array.from(value).some((character) => character.charCodeAt(0) < 32)
  )
    return "/";
  try {
    const url = new URL(value, "https://money-manager.invalid");
    if (url.origin !== "https://money-manager.invalid" || !appPaths.has(url.pathname)) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}
