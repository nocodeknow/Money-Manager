import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppRouter } from "../router";

const originalMatchMedia = window.matchMedia;

function mockMobileViewport() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("max-width: 1023px") || query.includes("max-width: 767px"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("mobile responsive layout", () => {
  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it("renders bottom navigation and More sheet on mobile viewports", async () => {
    mockMobileViewport();
    const user = userEvent.setup();
    render(<RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: ["/"] }))} />);

    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Transactions" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Accounts & people" })).toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: "More sections" }));
    const sheet = await screen.findByRole("dialog", { name: "More" });
    await user.click(within(sheet).getByRole("link", { name: "Reports" }));
    expect(await screen.findByRole("heading", { name: "Reports", level: 1 })).toBeInTheDocument();
  });

  it("renders stacked mobile transaction cards instead of wide tables on compact viewports", async () => {
    mockMobileViewport();
    const user = userEvent.setup();
    render(
      <RouterProvider
        router={createAppRouter(createMemoryHistory({ initialEntries: ["/transactions?period=all"] }))}
      />,
    );

    const list = await screen.findByRole("list", { name: "Transactions" });
    expect(screen.queryByRole("table", { name: "Transactions" })).not.toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: /Lunch/ }));
    expect(await screen.findByRole("dialog", { name: "Edit transaction" })).toBeInTheDocument();
  });
});
