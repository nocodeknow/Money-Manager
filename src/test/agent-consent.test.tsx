import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AgentConsent from "../pages/AgentConsent";
import { safeReturnTo } from "../../shared/auth";
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
it("shows scope and callback before approval and preserves the signed request on submission", async () => {
  window.history.replaceState(null, "", "/connect/agent?client_id=gemini&sig=signed");
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        name: "Gemini",
        callbackHost: "oauth-redirect.googleusercontent.com",
        scope: "inbox:submit offline_access",
      }),
    )
    .mockResolvedValueOnce(Response.json({ error: "expired" }, { status: 400 }));
  vi.stubGlobal("fetch", fetcher);
  render(<AgentConsent />);
  const allow = await screen.findByRole("button", { name: "Allow connection" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/download your full ledger JSON backup/)).toBeInTheDocument();
  expect(screen.queryByText(/use the comparison tools/)).toBeNull();
  fireEvent.click(allow);
  await screen.findByRole("alert");
  expect(fetcher).toHaveBeenLastCalledWith(
    "/api/auth/oauth2/consent",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ accept: true, oauth_query: "client_id=gemini&sig=signed" }),
    }),
  );
  await waitFor(() => expect(allow).not.toBeDisabled());
});
it("offers cancellation and restricts sign-in return paths to the specific consent page", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          name: "Gemini",
          callbackHost: "oauth-redirect.googleusercontent.com",
          scope: "inbox:submit",
        }),
      )
      .mockResolvedValueOnce(new Response("", { status: 400 })),
  );
  render(<AgentConsent />);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await screen.findByRole("alert");
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/auth/oauth2/consent",
    expect.objectContaining({ body: expect.stringContaining('"accept":false') }),
  );
  expect(safeReturnTo("/api/agent/oauth/consent?sig=test")).toBe("/api/agent/oauth/consent?sig=test");
  expect(safeReturnTo("/connect/agent?sig=test")).toBe("/connect/agent?sig=test");
  expect(safeReturnTo("/api/agent/mcp")).toBe("/");
});

it("explains transaction comparison access only when the read scope was requested", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        name: "Gemini",
        callbackHost: "oauth-redirect.googleusercontent.com",
        scope: "inbox:submit transactions:read offline_access",
      }),
    ),
  );
  render(<AgentConsent />);
  expect(await screen.findByText(/read ledger transactions and pending Inbox entries/)).toBeInTheDocument();
  expect(screen.getByText(/download your full ledger JSON backup/)).toBeInTheDocument();
});

it("blocks unsafe or mismatched redirect destinations returned by the consent endpoint", async () => {
  const assign = vi.fn();
  const originalLocation = window.location;
  vi.stubGlobal("location", {
    ...originalLocation,
    assign,
    get search() {
      return originalLocation.search;
    },
  });
  for (const url of ["javascript:alert(1)", "https://evil.example/cb", "not a url"]) {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            name: "Gemini",
            callbackHost: "oauth-redirect.googleusercontent.com",
            scope: "inbox:submit",
          }),
        )
        .mockResolvedValueOnce(Response.json({ url })),
    );
    const { unmount } = render(<AgentConsent />);
    fireEvent.click(await screen.findByRole("button", { name: "Allow connection" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Start again from Gemini.");
    expect(assign).not.toHaveBeenCalled();
    unmount();
  }
});
