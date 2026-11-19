import { measureStartupPhase } from "./startup-performance";
import { z } from "zod/v4";
import { accessStatusSchema, safeReturnTo } from "../../shared/auth";

export const AUTH_REQUIRED_EVENT = "money-manager:auth-required";
export const SIGNED_OUT_STORAGE_KEY = "money-manager.signed-out";

async function authRequest(path: string, body?: unknown, signal?: AbortSignal) {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error("Sign-in could not be completed. Please try again.");
  return response;
}
export async function loadAccessStatus(signal?: AbortSignal) {
  return measureStartupPhase("session", async () =>
    accessStatusSchema.parse(await (await authRequest("/api/session", undefined, signal)).json()),
  );
}
export async function googleSignIn(returnTo: string) {
  const response = await authRequest("/api/auth/sign-in/social", {
    provider: "google",
    callbackURL: safeReturnTo(returnTo),
    errorCallbackURL: "/sign-in",
  });
  const result = z.object({ url: z.string().url() }).parse(await response.json());
  const target = new URL(result.url);
  if (target.origin !== "https://accounts.google.com")
    throw new Error("Could not open Google sign-in. Please retry.");
  window.location.assign(target.href);
}
export async function passwordSignIn(email: string, password: string) {
  await authRequest("/api/auth/sign-in/email", { email, password });
}
export async function registerAppPassword(newPassword: string) {
  await authRequest("/api/auth/set-password", { newPassword });
}
export async function endSession() {
  await authRequest("/api/auth/sign-out", {});
  try {
    localStorage.setItem(SIGNED_OUT_STORAGE_KEY, crypto.randomUUID());
  } catch {
    // The current tab can still sign out when browser storage is unavailable.
  }
}
