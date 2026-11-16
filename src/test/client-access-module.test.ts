import { afterEach, expect, it, vi } from "vitest";
import { createClientAccess } from "../lib/portal-client";
import { AUTH_REQUIRED_EVENT } from "../lib/auth-client";

const settings = { clients: [], ledgers: [] };
afterEach(() => vi.restoreAllMocks());

it.each([
  ["settings", { clients: [], ledgers: "invalid" }],
  ["statements", { statements: [{ id: "ledger", entries: [] }] }],
  ["invitation", { url: "not a URL" }],
  ["registration", { success: false }],
  ["signout", {}],
])("rejects malformed %s responses before callers use them", async (operation, body) => {
  const access = createClientAccess(vi.fn().mockResolvedValue(Response.json(body)));
  const actions = {
    settings: () => access.loadSettings(),
    statements: () => access.loadStatements(),
    invitation: () => access.createInvitation("client"),
    registration: () => access.register("token", "password"),
    signout: () => access.signOut("client"),
  };
  await expect(actions[operation as keyof typeof actions]()).rejects.toThrow("invalid response");
});

it("reloads client access only after successful removal and encodes identifiers", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json(settings));
  await expect(createClientAccess(fetcher).remove("client/one")).resolves.toEqual(settings);
  expect(fetcher.mock.calls.map(([path, options]) => [path, options?.method])).toEqual([
    ["/api/clients/client%2Fone", "DELETE"],
    ["/api/clients", "GET"],
  ]);
});

it("does not reload or report success after a rejected removal", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ error: "Access denied." }, { status: 403 }));
  await expect(createClientAccess(fetcher).remove("client")).rejects.toThrow("Access denied.");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("notifies sign-in on expired sessions and handles non-JSON errors", async () => {
  const listener = vi.fn();
  window.addEventListener(AUTH_REQUIRED_EVENT, listener);
  try {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("Unavailable", { status: 401 }));
    await expect(createClientAccess(fetcher).loadSettings()).rejects.toThrow("Could not complete");
    expect(listener).toHaveBeenCalledOnce();
  } finally {
    window.removeEventListener(AUTH_REQUIRED_EVENT, listener);
  }
});

it("normalizes network and malformed JSON failures", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError("network"))
    .mockResolvedValueOnce(new Response("<html>proxy</html>"));
  const access = createClientAccess(fetcher);
  await expect(access.loadSettings()).rejects.toThrow("Check the connection");
  await expect(access.loadStatements()).rejects.toThrow("invalid response");
});

it("rejects invalid access settings without sending a write", async () => {
  const fetcher = vi.fn<typeof fetch>();
  await expect(
    createClientAccess(fetcher).save(
      {
        name: "Client",
        email: "client@example.test",
        enabled: true,
        googleEnabled: false,
        passwordEnabled: false,
        ledgerIds: ["per_client"],
      },
      null,
    ),
  ).rejects.toThrow("Enable at least one sign-in method.");
  expect(fetcher).not.toHaveBeenCalled();
});
