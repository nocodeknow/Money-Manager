import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import { handleCloudRequest } from "../../server/cloudflare";
import { D1LedgerDatabase } from "../../server/db/d1";
import { bootstrapLocalDatabase } from "../../server/db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { seedSession, responseCookies } from "./auth-fixture";
import { clientIdentity, clientStatements } from "../../server/api/client-portal";
import { snapshotResponseSchema } from "../../shared/contracts";
import { personPortalStatement } from "../../src/lib/account-ledger";
import { makeTx } from "../../src/state/store-model";
const bindings = env as CloudflareBindings & {
  TEST_MIGRATIONS: D1Migration[];
  TEST_AUTH_MIGRATIONS: D1Migration[];
};
let owner = "";
const req = (path: string, cookie = "", method = "GET", body?: unknown, ip = "portal-test") =>
  handleCloudRequest(
    new Request(`https://money.test${path}`, {
      method,
      headers: {
        Cookie: cookie,
        "cf-connecting-ip": ip,
        ...(body === undefined ? {} : { "Content-Type": "application/json", Origin: "https://money.test" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    bindings,
  );
beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  await applyD1Migrations(bindings.DB, bindings.TEST_AUTH_MIGRATIONS, "auth_migrations");
  await bootstrapLocalDatabase(new D1LedgerDatabase(bindings.DB), fixture);
  owner = (await seedSession(bindings.DB)).cookie;
});
const grant = (email: string, ledgerIds = ["per_friends"]) => ({
  email,
  name: "Client",
  enabled: true,
  googleEnabled: true,
  passwordEnabled: true,
  ledgerIds,
});
async function create(email: string, ids?: string[]) {
  const response = await req("/api/clients", owner, "POST", grant(email, ids));
  expect(response.status).toBe(201);
  const data = await response.json<{ clients: { id: string; email: string }[] }>();
  return data.clients.find((c) => c.email === email)!.id;
}
it("isolates clients from all owner APIs and other parties, including shared split transactions", async () => {
  await create("client-a@example.test");
  await create("client-b@example.test", ["per_alex"]);
  const a = await seedSession(bindings.DB, "client-a@example.test");
  const b = await seedSession(bindings.DB, "client-b@example.test");
  const status = await (await req("/api/session", a.cookie)).json<{ user: { role: string } }>();
  expect(status.user.role).toBe("client");
  for (const [path, method, body] of [
    ["/api/snapshot", "GET"],
    ["/api/backup", "GET"],
    ["/api/inbox", "GET"],
    ["/api/transaction-history", "GET"],
    ["/api/import-settings", "GET"],
    ["/api/checkpoints", "GET"],
    ["/api/agent-import/settings", "GET"],
    ["/api/clients", "GET"],
    ["/api/clients", "POST", grant("hacker@example.test")],
    ["/api/transactions", "POST", {}],
    ["/api/ledgers/per_alex", "DELETE"],
    ["/api/backup/restore", "POST", {}],
    ["/api/agent/oauth/details", "GET"],
  ] as [string, string, unknown?][]) {
    expect([401, 403]).toContain((await req(path, a.cookie, method, body)).status);
  }
  const response = await req(
    "/api/portal/statements?email=client-b@example.test&ledgerId=per_alex",
    a.cookie,
  );
  const data = await response.json<{
    statements: { id: string; entries: { id: string; debit: number; description: string }[] }[];
  }>();
  expect(data.statements.map((s) => s.id)).toEqual(["per_friends"]);
  expect(data.statements[0].entries.find((e) => e.id === "tx_split")?.debit).toBe(770);
  expect(data.statements[0].entries.find((e) => e.id === "tx_split")?.description).toBe("Shared dinner");
  const text = JSON.stringify(data);
  for (const secret of ["per_alex", "acc_kotak", "exp_others", "note", "1000", "230"])
    expect(text).not.toContain(secret);
  const other = await (await req("/api/portal/statements", b.cookie)).text();
  expect(other).toContain("per_alex");
  expect(other).not.toContain("per_friends");
  expect(other).not.toContain("Shared dinner");
  expect((await req("/api/portal/statements")).status).toBe(401);
});
it("suspends access and revokes cached sessions immediately, and cannot grant admin or bank access", async () => {
  const email = "revoked@example.test";
  const id = await create(email);
  const client = await seedSession(bindings.DB, email);
  const initial = await req("/api/session", client.cookie);
  const cached = responseCookies(initial, client.cookie);
  expect((await req(`/api/clients/${id}`, owner, "PUT", { ...grant(email), enabled: false })).status).toBe(
    200,
  );
  expect((await req("/api/portal/statements", cached)).status).toBe(401);
  expect(await clientIdentity(bindings.DB, email)).toBeNull();
  expect((await req("/api/clients", owner, "POST", grant("owner@example.test"))).status).toBe(400);
  expect((await req("/api/clients", owner, "POST", grant("bank@example.test", ["acc_hdfc"]))).status).toBe(
    400,
  );
  expect((await req(`/api/clients/${id}`, owner, "PUT", grant("changed@example.test"))).status).toBe(400);
});
it("supports single-use password enrollment/reset without Google, expires old invitations and enforces methods", async () => {
  const email = "password-client@example.test";
  const id = await create(email);
  const invite = async () =>
    (await (await req(`/api/clients/${id}/invite`, owner, "POST", {})).json<{ url: string }>()).url.split(
      "invite=",
    )[1];
  const old = await invite();
  const token = await invite();
  expect(
    (await req("/api/portal/register", "", "POST", { token: old, password: "test-password-12345" }, "old"))
      .status,
  ).toBe(400);
  const register = await req("/api/portal/register", "", "POST", { token, password: "test-password-12345" });
  expect(register.status).toBe(200);
  expect(
    (await req("/api/portal/register", "", "POST", { token, password: "attacker-password-12345" }, "replay"))
      .status,
  ).toBe(400);
  const login = await req("/api/auth/sign-in/email", "", "POST", { email, password: "test-password-12345" });
  expect(login.status).toBe(200);
  const cookie = responseCookies(login);
  expect((await req("/api/portal/statements", cookie)).status).toBe(200);
  const resetToken = await invite();
  expect(
    (
      await req(
        "/api/portal/register",
        "",
        "POST",
        { token: resetToken, password: "replacement-password-12345" },
        "reset",
      )
    ).status,
  ).toBe(200);
  expect((await req("/api/portal/statements", cookie)).status).toBe(401);
  expect(
    (
      await req(
        "/api/auth/sign-in/email",
        "",
        "POST",
        { email, password: "test-password-12345" },
        "old-password",
      )
    ).status,
  ).not.toBe(200);
  expect(
    (
      await req(
        "/api/auth/sign-in/email",
        "",
        "POST",
        { email, password: "replacement-password-12345" },
        "new-password",
      )
    ).status,
  ).toBe(200);

  expect(
    (await req(`/api/clients/${id}`, owner, "PUT", { ...grant(email), passwordEnabled: false })).status,
  ).toBe(200);
  expect(
    (await req("/api/auth/sign-in/email", "", "POST", { email, password: "test-password-12345" })).status,
  ).not.toBe(200);
  expect(await clientIdentity(bindings.DB, email, "google")).not.toBeNull();
  expect(await clientIdentity(bindings.DB, email, "password")).toBeNull();
  expect((await req(`/api/clients/${id}/invite`, owner, "POST", {})).status).toBe(400);
});
it("revokes all devices, invalidates invites when removed and returns no grants for unassigned clients", async () => {
  const email = "empty@example.test";
  const id = await create(email);
  // Ledger deletion or restore can remove a saved assignment.
  await bindings.DB.prepare("DELETE FROM portal_grants WHERE client_id=?").bind(id).run();
  const client = await seedSession(bindings.DB, email);
  expect(await (await req("/api/portal/statements", client.cookie)).json()).toEqual({ statements: [] });
  expect((await req(`/api/clients/${id}/sign-out`, owner, "POST", {})).status).toBe(200);
  expect((await req("/api/portal/statements", client.cookie)).status).toBe(401);
  const invite = await (await req(`/api/clients/${id}/invite`, owner, "POST", {})).json<{ url: string }>();
  expect((await req(`/api/clients/${id}`, owner, "DELETE")).status).toBe(204);
  expect(
    (
      await req(
        "/api/portal/register",
        "",
        "POST",
        { token: invite.url.split("invite=")[1], password: "test-password-12345" },
        "removed",
      )
    ).status,
  ).toBe(400);
  expect((await req("/api/snapshot", owner)).status).toBe(200);
});

it("rechecks changed grants and rejects expired invitations and unauthenticated management", async () => {
  const email = "reassigned@example.test";
  const id = await create(email);
  const old = await seedSession(bindings.DB, email);
  expect((await req(`/api/clients/${id}`, owner, "PUT", grant(email, ["per_alex"]))).status).toBe(200);
  expect((await req("/api/portal/statements", old.cookie)).status).toBe(401);
  const statements = await clientStatements(bindings.DB, email);
  expect(statements.map((s) => s.id)).toEqual(["per_alex"]);
  const invite = await (await req(`/api/clients/${id}/invite`, owner, "POST", {})).json<{ url: string }>();
  await bindings.DB.prepare(
    "UPDATE portal_clients SET invite_expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",
  )
    .bind(id)
    .run();
  expect(
    (
      await req(
        "/api/portal/register",
        "",
        "POST",
        { token: invite.url.split("invite=")[1], password: "test-password-12345" },
        "expired",
      )
    ).status,
  ).toBe(400);
  for (const [path, method] of [
    ["/api/clients", "POST"],
    [`/api/clients/${id}`, "PUT"],
    [`/api/clients/${id}`, "DELETE"],
    [`/api/clients/${id}/invite`, "POST"],
    [`/api/clients/${id}/sign-out`, "POST"],
  ]) {
    expect((await req(path, "", method, {})).status).toBe(403);
  }
  expect(
    (await req("/api/portal/register", "", "POST", { token: "a".repeat(64), password: "short" }, "weak"))
      .status,
  ).toBe(400);
});

it("allows only one concurrent redemption of an invitation", async () => {
  const email = "concurrent@example.test";
  const id = await create(email);
  const invite = await (await req(`/api/clients/${id}/invite`, owner, "POST", {})).json<{ url: string }>();
  const token = invite.url.split("invite=")[1];
  const responses = await Promise.all([
    req("/api/portal/register", "", "POST", { token, password: "first-password-12345" }, "concurrent-a"),
    req("/api/portal/register", "", "POST", { token, password: "second-password-12345" }, "concurrent-b"),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
  const credentials = await bindings.DB.prepare(
    "SELECT a.id FROM auth_account a JOIN auth_user u ON u.id=a.userId WHERE u.email=? AND a.providerId='credential'",
  )
    .bind(email)
    .all();
  expect(credentials.results).toHaveLength(1);
});

it("requires exactly one people ledger on create and update without changing grants on rejection", async () => {
  for (const ids of [[], ["per_friends", "per_alex"]]) {
    expect((await req("/api/clients", owner, "POST", grant("invalid-count@example.test", ids))).status).toBe(
      400,
    );
  }
  const email = "single-ledger@example.test";
  const id = await create(email);
  const client = await seedSession(bindings.DB, email);
  for (const ids of [[], ["per_friends", "per_alex"]]) {
    expect((await req(`/api/clients/${id}`, owner, "PUT", grant(email, ids))).status).toBe(400);
    const response = await req("/api/portal/statements", client.cookie);
    expect(response.status).toBe(200);
    const result = await response.json<{ statements: { id: string }[] }>();
    expect(result.statements.map((s) => s.id)).toEqual(["per_friends"]);
  }
});

it("preserves matching portal grants across backup restores while dropping removed ledgers", async () => {
  const backupRes = await req("/api/backup", owner);
  expect(backupRes.status).toBe(200);
  const backup = await backupRes.json();

  // Add an extra person ledger that is absent from the exported backup.
  const createPerson = await req("/api/people", owner, "POST", {
    id: "per_temp",
    name: "Temporary",
    openingBalance: 0,
    openedOn: "2026-01-01",
  });
  expect(createPerson.status).toBe(201);

  await create("kept@example.test", ["per_friends"]);
  await create("dropped@example.test", ["per_temp"]);
  const keptSession = await seedSession(bindings.DB, "kept@example.test");
  const droppedSession = await seedSession(bindings.DB, "dropped@example.test");

  const previewRes = await req("/api/backup/preview", owner, "POST", backup);
  expect(previewRes.status).toBe(200);
  const preview = await previewRes.json<{ revision: number }>();

  const restoreRes = await req("/api/backup/restore", owner, "POST", {
    backup,
    confirm: "REPLACE",
    expectedRevision: preview.revision,
    requestId: crypto.randomUUID(),
  });
  expect(restoreRes.status).toBe(200);

  const keptStatements = await (
    await req("/api/portal/statements", keptSession.cookie)
  ).json<{
    statements: { id: string }[];
  }>();
  expect(keptStatements.statements.map((s) => s.id)).toEqual(["per_friends"]);

  const droppedStatements = await (
    await req("/api/portal/statements", droppedSession.cookie)
  ).json<{
    statements: { id: string }[];
  }>();
  expect(droppedStatements.statements).toEqual([]);
});

it("preserves pending invites across name updates and revokes them when disabled", async () => {
  const email = "rename-invite@example.test";
  const id = await create(email, ["per_friends"]);
  const invite = await (await req(`/api/clients/${id}/invite`, owner, "POST", {})).json<{ url: string }>();
  const token = invite.url.split("invite=")[1];

  // Updating name while keeping password login enabled should preserve the pending invite.
  expect(
    (await req(`/api/clients/${id}`, owner, "PUT", { ...grant(email), name: "Renamed Client" })).status,
  ).toBe(200);
  // Disabling passwordEnabled should invalidate the pending invite.
  expect(
    (
      await req(`/api/clients/${id}`, owner, "PUT", {
        ...grant(email),
        name: "Renamed Client",
        passwordEnabled: false,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await req(
        "/api/portal/register",
        "",
        "POST",
        { token, password: "client-password-12345" },
        "revoked-invite",
      )
    ).status,
  ).toBe(400);

  // Re-enabling and renaming keeps a fresh invite redeemable.
  expect((await req(`/api/clients/${id}`, owner, "PUT", grant(email))).status).toBe(200);
  const fresh = await (await req(`/api/clients/${id}/invite`, owner, "POST", {})).json<{ url: string }>();
  const freshToken = fresh.url.split("invite=")[1];
  expect(
    (await req(`/api/clients/${id}`, owner, "PUT", { ...grant(email), name: "Updated Again" })).status,
  ).toBe(200);
  expect(
    (
      await req(
        "/api/portal/register",
        "",
        "POST",
        { token: freshToken, password: "client-password-12345" },
        "kept-invite",
      )
    ).status,
  ).toBe(200);
});

it("orders same-day portal entries identically in the browser and the D1 server statement", async () => {
  // Binary (SQLite) order: tx_B < tx__x < tx_a; localeCompare order: tx__x < tx_a < tx_B.
  const ids = ["tx_a", "tx__x", "tx_B"];
  expect([...ids].sort((a, b) => a.localeCompare(b))).not.toEqual(["tx_B", "tx__x", "tx_a"]);
  for (const [index, id] of ids.entries()) {
    const tx = makeTx(
      {
        type: "transfer",
        date: "2026-10-15",
        description: `Parity ${id}`,
        amount: 10 * (index + 1),
        accountId: index % 2 ? "per_friends" : "acc_hdfc",
        toAccountId: index % 2 ? "acc_hdfc" : "per_friends",
      },
      id,
    );
    const { date, type, accountId, toAccountId, lines, description } = tx;
    const response = await req("/api/transactions", owner, "POST", {
      id,
      date,
      type,
      accountId,
      toAccountId,
      lines,
      description,
    });
    expect(response.status).toBe(201);
  }
  const email = "parity@example.test";
  await create(email);
  const [server] = await clientStatements(bindings.DB, email);
  const snapshot = snapshotResponseSchema.parse(await (await req("/api/snapshot", owner)).json());
  const person = snapshot.people.find((p) => p.id === "per_friends")!;
  const local = personPortalStatement(person, snapshot.transactions);
  expect(server.entries.filter((e) => e.date === "2026-10-15").map((e) => e.id)).toEqual([
    "tx_B",
    "tx__x",
    "tx_a",
  ]);
  expect(local.entries).toEqual(server.entries);
  expect(local.closingBalance).toBe(server.closingBalance);
});
