import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { searchSchema } from "../navigation";
import { createAppRouter } from "../router";
import { apiRepository } from "../data/repository";

describe("routing", () => {
  it("navigates Settings sections by keyboard and records the selected section", async () => {
    const user = userEvent.setup();
    const history = createMemoryHistory({ initialEntries: ["/settings"] });
    const router = createAppRouter(history);
    render(<RouterProvider router={router} />);
    const general = await screen.findByRole("tab", { name: /General/ }, { timeout: 5000 });
    general.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: /Security/ })).toHaveFocus();
    expect(await screen.findByRole("tabpanel", { name: /Security/ })).toBeInTheDocument();
    expect(router.state.location.search.section).toBe("security");
  });
  it("loads Transactions in StrictMode without lazy component errors", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(
        <StrictMode>
          <RouterProvider
            router={createAppRouter(createMemoryHistory({ initialEntries: ["/transactions?period=all"] }))}
          />
        </StrictMode>,
      );
      expect(
        await screen.findByRole("table", { name: "Transactions" }, { timeout: 5000 }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });
  it("validates untrusted filter parameters", () => {
    const params = searchSchema.parse({
      type: "invalid",
      month: "2030-99",
      range: "0",
      from: "2026-02-30",
      q: "Coffee",
      section: "unknown",
    });
    expect(params.type).toBeUndefined();
    expect(params.month).toBeUndefined();
    expect(params.range).toBeUndefined();
    expect(params.from).toBeUndefined();
    expect(params.q).toBe("Coffee");
    expect(params.section).toBeUndefined();
  });
  it("loads a filtered deep link, preserves filters between pages and supports Back", async () => {
    const user = userEvent.setup();
    const history = createMemoryHistory({ initialEntries: ["/transactions?q=Earnings&type=income"] });
    const router = createAppRouter(history);
    render(<RouterProvider router={router} />);
    const search = await screen.findByRole("searchbox", { name: "Search transactions" });
    expect(search).toHaveValue("Earnings");
    await user.click(screen.getByRole("link", { name: "Reports" }));
    expect(await screen.findByRole("heading", { name: "Reports", level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Categories" }));
    await waitFor(() => expect(router.state.location.search.tab).toBe("categories"));
    await act(async () => {
      history.back();
    });
    expect(await screen.findByRole("searchbox", { name: "Search transactions" })).toHaveValue("Earnings");
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: "Search transactions" }));
    await user.click(screen.getByRole("radio", { name: /^All$/ }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(router.state.location.search.q).toBe(""));
    expect(screen.getByRole("searchbox", { name: "Search transactions" })).toHaveValue("");
    await user.click(screen.getByRole("link", { name: "Reports" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Categories" })).toHaveAttribute("aria-selected", "true"),
    );
  });
});

it("restores the original opener after a lazy dialog closes", async () => {
  const user = userEvent.setup();
  render(<RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: ["/"] }))} />);
  const trigger = await screen.findByRole("button", { name: "Add transaction" });
  await user.click(trigger);
  await screen.findByRole("dialog", { name: "Add transaction" });
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("keeps collapsed navigation usable and restores the preference on remount", async () => {
  const user = userEvent.setup();
  localStorage.removeItem("money-manager.sidebar-collapsed");
  const mount = () =>
    render(
      <RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: ["/settings"] }))} />,
    );
  try {
    const first = mount();
    await user.click(await screen.findByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("link", { name: "Transactions" }));
    expect(await screen.findByRole("heading", { name: "Transactions", level: 1 })).toBeInTheDocument();
    first.unmount();
    mount();
    const expand = await screen.findByRole("button", { name: "Expand sidebar" });
    expand.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toHaveAttribute("aria-expanded", "true");
  } finally {
    localStorage.removeItem("money-manager.sidebar-collapsed");
  }
});

it.each(["expense", "income", "transfer", "split"])(
  "keeps the %s transaction filter exclusive",
  async (type) => {
    render(
      <RouterProvider
        router={createAppRouter(
          createMemoryHistory({ initialEntries: [`/transactions?type=${type}&period=all`] }),
        )}
      />,
    );
    const table = await screen.findByRole("table", { name: "Transactions" });
    const rows = within(table).getAllByRole("row").slice(1);
    const expected = apiRepository.initialSnapshot!.transactions.filter((tx) => tx.type === type);
    expect(rows).toHaveLength(expected.length);
    expect(within(table).queryByRole("columnheader", { name: "Type" })).not.toBeInTheDocument();
    for (const row of rows) {
      const cells = within(row).getAllByRole("cell");
      expect(cells).toHaveLength(4);
      expect(expected.map((tx) => tx.description)).toContain(cells[2].textContent);
    }
    await userEvent.setup().click(screen.getByRole("radio", { name: /^All$/ }));
    expect(await within(table).findByRole("columnheader", { name: "Type" })).toBeInTheDocument();
  },
);

it("hides archived accounts even in saved links and preserves their transactions", async () => {
  apiRepository.initialSnapshot!.accounts[1].archived = true;
  const user = userEvent.setup();
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/accounts?selected=acc_kotak"] }));
  render(<RouterProvider router={router} />);
  await screen.findByRole("heading", { name: "Accounts & people", level: 1 });
  expect(screen.queryByText("Kotak")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "HDFC", level: 2 })).toBeInTheDocument();
  await act(async () => {
    await router.navigate({ to: "/transactions", search: { accountId: "acc_kotak", period: "all" } });
  });
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(within(table).getByText("Shared dinner")).toBeInTheDocument();
  expect(within(table).getByText(/Kotak →/)).toBeInTheDocument();
  await user.click(within(table).getByText("Shared dinner"));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});

it("hides archived people from saved selections while keeping transfer history accessible", async () => {
  apiRepository.initialSnapshot!.people[1].archived = true;
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/accounts?selected=per_alex"] }));
  render(<RouterProvider router={router} />);
  await screen.findByRole("heading", { name: "Accounts & people", level: 1 });
  expect(screen.queryByText("Alex")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "HDFC", level: 2 })).toBeInTheDocument();
  await act(async () => {
    await router.navigate({ to: "/transactions", search: { accountId: "per_alex", period: "all" } });
  });
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(within(table).getByText("Shared settlement")).toBeInTheDocument();
  expect(within(table).getByText(/Alex/)).toBeInTheDocument();
});
