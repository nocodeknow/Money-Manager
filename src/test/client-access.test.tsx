import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
  Outlet,
} from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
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
function ClientTestApp() {
  return (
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
    </AuthContext.Provider>
  );
}
function renderClients() {
  render(<ClientTestApp />);
}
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
  renderClients();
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
  await user.click(screen.getByRole("button", { name: "Create invitation" }));
  expect(await screen.findByLabelText("Private registration link")).toHaveValue(
    "https://money.test/portal#invite=private-token",
  );
});

it("keeps the overview free of forms and protects a changed draft when closing", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(() => Promise.resolve(Response.json(settings))),
  );
  renderClients();
  await screen.findByRole("table", { name: "Clients" });
  expect(screen.queryByRole("textbox", { name: "Client name" })).toBeNull();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Add client" }));
  await user.type(screen.getByRole("textbox", { name: "Client name" }), "Unsaved client");
  await user.keyboard("{Escape}");
  const discard = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  await user.click(within(discard).getByRole("button", { name: "Keep editing" }));
  expect(screen.getByRole("textbox", { name: "Client name" })).toHaveValue("Unsaved client");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(
    within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", {
      name: "Discard changes",
    }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("requires confirmation before removing client access", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation((_path: string, options?: RequestInit) =>
      Promise.resolve(Response.json(options?.method === "DELETE" ? { success: true } : settings)),
    );
  vi.stubGlobal("fetch", fetcher);
  renderClients();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /Edit Alex/ }));
  expect(screen.getByRole("button", { name: "Save access" })).toBeDisabled();
  await user.click(screen.getByText("Access management"));
  await user.click(screen.getByRole("button", { name: "Remove access" }));
  const confirm = await screen.findByRole("dialog", { name: "Remove client access?" });
  expect(fetcher.mock.calls.some(([, options]) => options?.method === "DELETE")).toBe(false);
  await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("dialog", { name: "Edit client access" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Remove access" }));
  await user.click(
    within(await screen.findByRole("dialog", { name: "Remove client access?" })).getByRole("button", {
      name: "Confirm removal",
    }),
  );
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      "/api/clients/client-1",
      expect.objectContaining({ method: "DELETE" }),
    ),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Ledger entries are preserved");
});

it("protects unsaved edits during route navigation and proceeds only after discard", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(() => Promise.resolve(Response.json(settings))),
  );
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/settings"] }),
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/settings", component: ClientTestApp }),
      createRoute({ getParentRoute: () => root, path: "/", component: () => <p>Destination</p> }),
    ]),
  });
  await router.load();
  render(<RouterProvider router={router} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Add client" }));
  await user.type(screen.getByRole("textbox", { name: "Client name" }), "Unsaved");
  await act(async () => {
    void router.navigate({ to: "/" });
  });
  const confirmation = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  await user.click(within(confirmation).getByRole("button", { name: "Keep editing" }));
  expect(router.state.location.pathname).toBe("/settings");
  expect(screen.getByRole("textbox", { name: "Client name" })).toHaveValue("Unsaved");
  await act(async () => {
    void router.navigate({ to: "/" });
  });
  await user.click(
    within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", {
      name: "Discard changes",
    }),
  );
  expect(await screen.findByText("Destination")).toBeVisible();
});
