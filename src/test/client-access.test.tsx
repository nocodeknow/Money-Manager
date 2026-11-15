import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { AuthContext } from "../auth-context";
import { ClientAccessCard } from "../features/settings/client-access";
const client = {
  id: "client-1",
  email: "alex@example.test",
  name: "Alex",
  enabled: true,
  googleEnabled: true,
  passwordEnabled: true,
  ledgerIds: ["per_alex"],
  registered: false,
  passwordSet: false,
  inviteExpiresAt: null,
};
const settings = {
  clients: [client],
  ledgers: [
    { id: "per_alex", name: "Alex ledger" },
    { id: "per_other", name: "Other ledger" },
  ],
};
afterEach(() => vi.unstubAllGlobals());
it("lets the owner select one ledger, control login methods, and obtain an invitation", async () => {
  const fetcher = vi
    .fn<(path: string, options?: RequestInit) => Promise<Response>>()
    .mockImplementation((path) =>
      Promise.resolve(
        Response.json(
          path.endsWith("/invite") ? { url: "https://money.test/portal#invite=private-token" } : settings,
        ),
      ),
    );
  vi.stubGlobal("fetch", fetcher);
  render(
    <AuthContext.Provider
      value={{
        status: {
          mode: "cloud",
          configured: true,
          user: { name: "Owner", email: "owner@example.test", passwordSet: true, role: "admin" },
        },
        signOut: vi.fn(),
      }}
    >
      <ClientAccessCard />
    </AuthContext.Provider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /alex@example.test/ }));
  expect(screen.getByLabelText("Email address")).toHaveAttribute("readonly");
  await user.click(screen.getByRole("button", { name: "Assigned ledger" }));
  await user.click(screen.getByRole("option", { name: "Other ledger" }));
  await user.click(screen.getByLabelText("Google", { exact: true }));
  await user.click(screen.getByRole("button", { name: "Save access" }));
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith("/api/clients/client-1", expect.objectContaining({ method: "PUT" })),
  );
  const saved = fetcher.mock.calls.find((call) => call[0] === "/api/clients/client-1");
  expect(JSON.parse(String(saved?.[1]?.body))).toEqual({
    name: "Alex",
    email: client.email,
    enabled: true,
    googleEnabled: false,
    passwordEnabled: true,
    ledgerIds: ["per_other"],
  });
  await user.click(screen.getByRole("button", { name: "Create registration / reset link" }));
  expect(await screen.findByLabelText("Private registration link")).toHaveValue(
    "https://money.test/portal#invite=private-token",
  );
});
