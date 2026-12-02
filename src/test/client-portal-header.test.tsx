import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ClientPortal from "../pages/ClientPortal";
import { clientAccess } from "../lib/portal-client";
import { THEME_STORAGE_KEY } from "../lib/theme";

vi.mock("../lib/portal-client", () => ({ clientAccess: { loadStatements: vi.fn().mockResolvedValue([]) } }));

describe("Client portal header", () => {
  beforeEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    vi.mocked(clientAccess.loadStatements).mockResolvedValue([]);
  });
  it("shows the statement heading without an assigned ledger and cycles themes", async () => {
    const user = userEvent.setup();
    render(<ClientPortal />);
    await screen.findByText("No ledger assigned");
    const install = screen.getByRole("button", { name: "Install app" });
    expect(install.nextElementSibling).toHaveAttribute("aria-label", "Theme: system. Switch to dark");
    expect(screen.getByRole("heading", { name: "Client Statement" })).toBeInTheDocument();
    expect(screen.queryByAltText("Money Manager")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveAttribute("title", "Sign out");
    await user.click(screen.getByRole("button", { name: "Theme: system. Switch to dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Theme: dark. Switch to light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    await user.click(screen.getByRole("button", { name: "Theme: light. Switch to system" }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });

  it.each([
    { id: "per_joe", name: "Joe", avatarFile: "joe-avatar.webp" },
    { id: "per_mom", name: "Mom", avatarFile: "mom-avatar.webp" },
    { id: "per_malli", name: "Malli", avatarFile: null },
  ])("shows $name’s ledger name and person chip", async ({ id, name, avatarFile }) => {
    vi.mocked(clientAccess.loadStatements).mockResolvedValue([
      { id, name, openedOn: "2026-01-01", openingBalance: 0, closingBalance: 0, entries: [] },
    ]);
    render(<ClientPortal />);

    expect(await screen.findByRole("heading", { name, level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Client Statement")).toBeInTheDocument();
    if (avatarFile) {
      expect(screen.getByAltText("")).toHaveAttribute("src", expect.stringContaining(avatarFile));
    } else {
      expect(screen.getByText(name[0])).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("keeps loaded statements visible while refreshing on tab focus", async () => {
    let resolveSecond!: (value: never[]) => void;
    vi.mocked(clientAccess.loadStatements)
      .mockResolvedValueOnce([
        {
          id: "per_alex",
          name: "Alex",
          openedOn: "2026-01-01",
          openingBalance: 0,
          closingBalance: 50,
          entries: [],
        },
      ])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    render(<ClientPortal />);
    expect(await screen.findByRole("heading", { name: "Alex", level: 1 })).toBeInTheDocument();

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.queryByText(/Loading your ledger/i)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Alex", level: 1 })).toBeInTheDocument();

    await act(async () => {
      resolveSecond([]);
    });
    expect(await screen.findByText("No ledger assigned")).toBeInTheDocument();
  });
});
