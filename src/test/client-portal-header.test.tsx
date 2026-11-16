import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ClientPortal from "../pages/ClientPortal";
import { THEME_STORAGE_KEY } from "../lib/theme";

vi.mock("../lib/portal-client", () => ({ clientAccess: { loadStatements: vi.fn().mockResolvedValue([]) } }));

describe("Client portal header", () => {
  beforeEach(() => localStorage.removeItem(THEME_STORAGE_KEY));
  it("shows branding and cycles system, dark and light from an icon control", async () => {
    const user = userEvent.setup();
    render(<ClientPortal />);
    await screen.findByText("No ledger assigned");
    const install = screen.getByRole("button", { name: "Install app" });
    expect(install.nextElementSibling).toHaveAttribute("aria-label", "Theme: system. Switch to dark");
    expect(screen.getByRole("heading", { name: "Money Manager" })).toBeInTheDocument();
    expect(screen.getByText("Client Statement")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Money Manager" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveAttribute("title", "Sign out");
    await user.click(screen.getByRole("button", { name: "Theme: system. Switch to dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Theme: dark. Switch to light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    await user.click(screen.getByRole("button", { name: "Theme: light. Switch to system" }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });
});
