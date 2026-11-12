export const testAuthEnvironment = {
  BETTER_AUTH_URL: "https://money.test",
  BETTER_AUTH_SECRET: "test-only-worker-auth-secret-at-least-32-characters",
  GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "test-google-secret",
  AUTH_ALLOWED_EMAILS: "owner@example.test",
};

/** Seed a real D1 session and sign its cookie. Never included in application code. */
export async function seedSession(
  db: D1Database,
  email = "owner@example.test",
  verified = true,
  expiresAt = new Date(Date.now() + 7 * 86_400_000),
) {
  const id = crypto.randomUUID();
  const token = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.batch([
    db
      .prepare("INSERT INTO auth_user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,?,?,?)")
      .bind(id, "Test Owner", email, Number(verified), now, now),
    db
      .prepare("INSERT INTO auth_session(id,token,userId,expiresAt,createdAt,updatedAt) VALUES(?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), token, id, expiresAt.toISOString(), now, now),
  ]);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(testAuthEnvironment.BETTER_AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  const cookie = `__Secure-money-manager.session_token=${encodeURIComponent(token + "." + btoa(String.fromCharCode(...new Uint8Array(signature))))}`;
  return { cookie, token, id };
}

export function responseCookies(response: Response, original = "") {
  const cookies = new Map(
    original
      .split("; ")
      .filter(Boolean)
      .map((value) => {
        const i = value.indexOf("=");
        return [value.slice(0, i), value.slice(i + 1)];
      }),
  );
  for (const value of response.headers.getSetCookie()) {
    const pair = value.split(";")[0];
    const i = pair.indexOf("=");
    if (value.toLowerCase().includes("max-age=0")) cookies.delete(pair.slice(0, i));
    else cookies.set(pair.slice(0, i), pair.slice(i + 1));
  }
  return Array.from(cookies, ([key, value]) => `${key}=${value}`).join("; ");
}
