import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { createAppRouter } from "../router";
import { monthLabel, todayIST } from "../lib/format";
import { TransactionDialogShell } from "../features/transactions/transaction-dialog-shell";

it.each([
  ["/", "Month"],
  ["/reports", "Report period"],
])("navigates months on %s without taking arrows from controls or dialogs", async (path, label) => {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [`${path}?month=2026-09`] }));
  render(<RouterProvider router={router} />);
  await screen.findByRole("button", { name: label });
  fireEvent.keyDown(document.body, { key: "ArrowLeft" });
  await waitFor(() => expect(router.state.location.search.month).toBe("2026-08"));
  fireEvent.keyDown(document.body, { key: "ArrowRight" });
  await waitFor(() => expect(router.state.location.search.month).toBe("2026-09"));
  fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true });
  fireEvent.keyDown(document.body, { key: "ArrowLeft", isComposing: true });
  fireEvent.keyDown(document.body, { key: "ArrowLeft", repeat: true });
  fireEvent.keyDown(screen.getByRole("button", { name: label }), { key: "ArrowLeft" });
  expect(router.state.location.search.month).toBe("2026-09");
  fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
  await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
  fireEvent.keyDown(document.body, { key: "ArrowLeft" });
  fireEvent.keyDown(document.body, { key: "n" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(router.state.location.search.month).toBe("2026-09");
  await userEvent.setup().keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(document.body, { key: "ArrowLeft" });
  await waitFor(() => expect(router.state.location.search.month).toBe("2026-08"));
});

it("starts from the latest month in All time reports and stops at month bounds", async () => {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/reports"] }));
  render(<RouterProvider router={router} />);
  await screen.findByRole("button", { name: "Report period" });
  fireEvent.keyDown(document.body, { key: "ArrowLeft" });
  const currentMonth = todayIST().slice(0, 7);
  await waitFor(() => expect(router.state.location.search.month).toBe(currentMonth));
  fireEvent.keyDown(document.body, { key: "ArrowRight" });
  expect(router.state.location.search.month).toBe(currentMonth);
  await router.navigate({ to: "/reports", search: { month: "2026-04" } });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Report period" })).toHaveTextContent(monthLabel("2026-04")),
  );
  fireEvent.keyDown(document.body, { key: "ArrowLeft" });
  expect(router.state.location.search.month).toBe("2026-04");
});

it("focuses page search with slash and leaves text entry untouched", async () => {
  render(
    <RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: ["/transactions"] }))} />,
  );
  const search = await screen.findByRole("searchbox", { name: "Search transactions" });
  fireEvent.keyDown(document.body, { key: "/" });
  expect(search).toHaveFocus();
  await userEvent.setup().type(search, "normal/?n");
  expect(search).toHaveValue("normal/?n");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("opens a person or account ledger directly with Ctrl+K", async () => {
  const user = userEvent.setup();
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/transactions?q=Lunch"] }));
  render(<RouterProvider router={router} />);
  const pageSearch = await screen.findByRole("searchbox", { name: "Search transactions" });
  await user.click(pageSearch);
  await user.keyboard("{Control>}k{/Control}");
  const search = await screen.findByRole("combobox", { name: "Search ledgers" });
  expect(search).toHaveFocus();
  await user.keyboard("no such ledger{Enter}");
  expect(screen.getByText("No matches found.")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/transactions");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(pageSearch).toHaveFocus());

  await user.keyboard("{Control>}k{/Control}alex{Enter}");
  await waitFor(() => expect(router.state.location.pathname).toBe("/ledger"));
  expect(router.state.location.search).toEqual({ ledgerId: "per_alex" });
  expect(await screen.findByRole("button", { name: "Ledger account or person" })).toHaveTextContent("Alex");

  await user.keyboard("{Control>}k{/Control}hdfc");
  await user.click(await screen.findByRole("option", { name: "HDFC" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ ledgerId: "acc_hdfc" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["ctrlKey", "metaKey"])(
  "saves a transaction with %s+Enter and suppresses repeats",
  async (modifier) => {
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <TransactionDialogShell title="Test transaction" onClose={() => {}} footer={null} busy={false}>
        <form onSubmit={submit}>
          <input aria-label="Test amount" />
        </form>
      </TransactionDialogShell>,
    );
    const input = await screen.findByRole("textbox", { name: "Test amount" });
    fireEvent.keyDown(input, { key: "Enter", [modifier]: true });
    expect(submit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: "Enter", [modifier]: true, repeat: true });
    fireEvent.keyDown(input, { key: "Enter", [modifier]: true, isComposing: true });
    expect(submit).toHaveBeenCalledTimes(1);
  },
);
