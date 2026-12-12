import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import * as ledgerImage from "../lib/ledger-image";
import { apiRepository } from "../data/repository";
import { createAppRouter } from "../router";
import { addDays, fmtDate, todayIST } from "../lib/format";

function mount(path: string) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createAppRouter(history);
  render(<RouterProvider router={router} />);
  return { router, history };
}

it("selects HDFC by default from the Ledger menu without mixing all accounts", async () => {
  const user = userEvent.setup();
  mount("/ledger?period=all");
  await screen.findByRole("heading", { name: "Ledger", level: 1 });
  expect(screen.getByRole("button", { name: "Ledger account or person" })).toHaveTextContent("HDFC");
  const table = await screen.findByRole("table", { name: "Ledger" });
  expect(within(table).queryByText("Shared dinner")).not.toBeInTheDocument();
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Date", "Category / account", "Description", "Type", "Amount", "Running balance"]);
  expect(
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[2].textContent),
  ).toEqual(["Earnings", "Lunch"]);
  expect(within(table).getAllByRole("columnheader")[0]).toHaveAttribute("aria-sort", "ascending");
  const earnings = within(table).getAllByRole("button", { name: "Earnings" })[0].closest("tr")!;
  const lunch = within(table).getByRole("button", { name: "Lunch" }).closest("tr")!;
  expect(within(earnings).getAllByRole("cell")[5]).toHaveTextContent("₹20,000");
  expect(within(lunch).getAllByRole("cell")[5]).toHaveTextContent("₹19,989.99");
  expect(screen.queryByRole("radio", { name: "Expense" })).not.toBeInTheDocument();
  expect(within(earnings).getAllByRole("cell")[1]).toHaveTextContent("Earnings");
  expect(within(earnings).getAllByRole("cell")[1]).not.toHaveTextContent("HDFC");
  expect(within(lunch).getAllByRole("cell")[1]).not.toHaveTextContent("HDFC");
  await user.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Lunch");
  const filtered = await screen.findByRole("table", { name: "Ledger" });
  expect(within(filtered).getAllByRole("row")).toHaveLength(2);
  expect(within(filtered).getAllByRole("cell")[5]).toHaveTextContent("₹19,989.99");
});

it("calculates the running balance from the selected person's split share and opens entry details", async () => {
  mount("/ledger?ledgerId=per_friends&period=all");
  const table = await screen.findByRole("table", { name: "Ledger" });
  const row = within(table).getByRole("button", { name: "Shared dinner" }).closest("tr")!;
  expect(within(row).getAllByRole("cell")[5]).toHaveTextContent("₹770");
  expect(within(row).getAllByRole("cell")[1]).toHaveTextContent("Kotak");
  expect(within(row).getAllByRole("cell")[1]).toHaveTextContent("Others");
  expect(within(row).getAllByRole("cell")[1]).not.toHaveTextContent("Friends");
  const user = userEvent.setup();
  await user.click(within(row).getByRole("button", { name: "Shared dinner" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});

it("wires Accounts & people to Ledger and keeps Transactions as a separate daybook", async () => {
  const { router, history } = mount("/accounts?selected=per_alex");
  const user = userEvent.setup();
  await screen.findByRole("heading", { name: "Accounts & people", level: 1 });
  expect(screen.getByRole("table", { name: "Alex ledger" })).toBeInTheDocument();
  expect(screen.queryByText("Balance brought forward")).not.toBeInTheDocument();
  expect(
    screen.queryByText("One account per person — direction is derived from the balance"),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("as on 28-09-2026")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Open in transactions" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Open Ledger/ }));
  await screen.findByRole("heading", { name: "Ledger", level: 1 });
  expect(router.state.location.search.ledgerId).toBe("per_alex");
  expect(screen.getByRole("button", { name: "15 Days" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "All time" }));
  await user.click(screen.getByRole("link", { name: "Transactions" }));
  await screen.findByRole("heading", { name: "Transactions", level: 1 });
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(within(table).getAllByRole("button", { name: "Earnings" })[0]).toBeInTheDocument();
  expect(within(table).getByText("Shared dinner")).toBeInTheDocument();
  await user.click(screen.getByRole("link", { name: "Ledger" }));
  expect(await screen.findByRole("table", { name: "Ledger" })).toBeInTheDocument();
  await act(async () => {
    history.back();
  });
  expect(await screen.findByRole("table", { name: "Transactions" })).toBeInTheDocument();
});

it("applies account, category and date links to the daybook and clears them together", async () => {
  const user = userEvent.setup();
  const { router } = mount(
    "/transactions?accountId=acc_hdfc&category=inc_earnings&period=custom&from=2026-09-25&to=2026-09-25",
  );
  const table = await screen.findByRole("table", { name: "Transactions" });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(screen.getByRole("radio", { name: "Expense" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Choose date range" })).toHaveTextContent(
    `${fmtDate("2026-09-25")} – ${fmtDate("2026-09-25")}`,
  );
  expect(screen.getByRole("button", { name: "Filter by category" })).toHaveTextContent("Earnings");
  expect(screen.getByRole("button", { name: "Filter by account or person" })).toHaveTextContent("HDFC");
  const earnings = within(table).getAllByRole("button", { name: "Earnings" })[0].closest("tr")!;
  expect(within(earnings).getAllByRole("cell")[1]).toHaveTextContent("HDFC");
  expect(within(table).queryByText("Shared settlement")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  const cleared = await screen.findByRole("table", { name: "Transactions" });
  expect(within(cleared).getAllByRole("row")).toHaveLength(5);
  expect(within(cleared).getByText("Shared settlement")).toBeInTheDocument();
  expect(within(cleared).getAllByRole("columnheader")[0]).toHaveAttribute("aria-sort", "descending");
  expect(router.state.location.search).not.toHaveProperty("category");
  expect(router.state.location.search.accountId).toBeUndefined();
  expect(router.state.location.search.from).toBeUndefined();
});

it("keeps archived ledger history accessible through a saved link", async () => {
  apiRepository.initialSnapshot!.accounts[1].archived = true;
  mount("/ledger?ledgerId=acc_kotak&period=all");
  const table = await screen.findByRole("table", { name: "Ledger" });
  expect(screen.getByRole("button", { name: "Ledger account or person" })).toHaveTextContent("Kotak");
  expect(within(table).getByText("Shared dinner")).toBeInTheDocument();
  expect(within(table).getByText("₹0.00")).toBeInTheDocument();
});

it("does not silently choose another ledger when the requested id is invalid", async () => {
  mount("/ledger?ledgerId=missing");
  expect(await screen.findByText("Account or person not found")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("removes generated opening narration from account displays while retaining user-written details", async () => {
  apiRepository.initialSnapshot!.accounts[0].detail = "Opening master account for HDFC";
  apiRepository.initialSnapshot!.accounts[1].detail = "Holiday savings";
  mount("/accounts");
  await screen.findByRole("heading", { name: "Accounts & people", level: 1 });
  expect(screen.queryByText(/Opening master account/)).not.toBeInTheDocument();
  expect(screen.getByText(/Holiday savings/)).toBeInTheDocument();
  expect(screen.queryByText("Balance brought forward")).not.toBeInTheDocument();
});

it("ignores a saved Ledger type filter after removing its picker", async () => {
  mount("/ledger?ledgerId=acc_hdfc&type=income&period=all");
  const table = await screen.findByRole("table", { name: "Ledger" });
  expect(within(table).getByRole("button", { name: "Lunch" })).toBeInTheDocument();
  expect(within(table).getAllByRole("button", { name: "Earnings" })[0]).toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
});

it("applies a custom Ledger date range without resetting the running balance", async () => {
  const { router } = mount("/ledger?ledgerId=acc_hdfc&period=all");
  await screen.findByRole("table", { name: "Ledger" });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Custom" }));
  await user.click(screen.getByRole("button", { name: "Choose date range" }));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-09-26" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-09-26" } });
  expect(screen.getByLabelText("To")).toHaveValue("26-09-2026");
  await user.click(screen.getByRole("button", { name: "Apply" }));
  const table = await screen.findByRole("table", { name: "Ledger" });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getAllByRole("cell")[5]).toHaveTextContent("₹19,989.99");
  expect(router.state.location.search.period).toBe("custom");
  expect(router.state.location.search.from).toBe("2026-09-26");
  const opening = screen.getByRole("status", { name: "Ledger opening balance" });
  expect(opening).toHaveTextContent("Opening balance as on 26-09-2026");
  expect(opening).toHaveTextContent("₹20,000");
  await user.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Lunch");
  expect(opening).toHaveTextContent("₹20,000");
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(within(screen.getByRole("table", { name: "Ledger" })).getAllByRole("row")).toHaveLength(3);
  expect(router.state.location.search.ledgerId).toBe("acc_hdfc");
});

it("offers the requested Ledger presets and displays only the opening date beside them", async () => {
  const { router } = mount("/ledger?ledgerId=acc_hdfc");
  await screen.findByRole("heading", { name: "Ledger", level: 1 });
  const user = userEvent.setup();
  expect(screen.getByRole("button", { name: "15 Days" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByRole("button", { name: "Choose date range" })).not.toBeInTheDocument();
  const controls = screen.getByRole("button", { name: "All time" }).parentElement!;
  expect(
    within(controls)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["All time", "7 Days", "15 Days", "30 Days", "Custom"]);
  expect(screen.queryByRole("button", { name: "Ledger date period" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Last 90 days" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "This month" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Last month" })).not.toBeInTheDocument();
  const today = todayIST();
  await user.click(screen.getByRole("button", { name: "7 Days" }));
  expect(screen.getByRole("button", { name: "7 Days" })).toHaveAttribute("aria-pressed", "true");
  expect(router.state.location.search.period).toBe("7");
  expect(screen.getByRole("status", { name: "Ledger opening balance" })).toHaveTextContent(
    `Opening balance as on ${fmtDate(addDays(today, -6))}`,
  );
  await user.click(screen.getByRole("button", { name: "30 Days" }));
  expect(router.state.location.search.period).toBe("30");
  expect(screen.getByRole("status", { name: "Ledger opening balance" })).toHaveTextContent(
    `Opening balance as on ${fmtDate(addDays(today, -29))}`,
  );
  expect(screen.queryByRole("button", { name: "Choose date range" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Custom" }));
  expect(screen.getByRole("button", { name: "Choose date range" })).toHaveTextContent(
    `${fmtDate(addDays(today, -29))} – ${fmtDate(today)}`,
  );
  await user.click(screen.getByRole("button", { name: "All time" }));
  expect(screen.queryByRole("button", { name: "Choose date range" })).not.toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Ledger opening balance" })).toHaveTextContent("₹10,000");
});

it("includes prior split allocations in a person's opening balance, excluding entries on the start date", async () => {
  mount("/ledger?ledgerId=per_friends&period=custom&from=2026-09-28&to=2026-09-28");
  const table = await screen.findByRole("table", { name: "Ledger" });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getAllByRole("cell")[5]).toHaveTextContent("₹870");
  expect(screen.getByRole("status", { name: "Ledger opening balance" })).toHaveTextContent("₹770");
});

it.each([
  ["acc_hdfc", "₹1,000.00", "Split", "text-red-11"],
  ["per_friends", "₹700.00", "Split", "text-jade-11"],
  ["per_alex", "₹300.00", "Split", "text-jade-11"],
])("shows only %s's allocation of a split with multiple people", async (ledgerId, amount, badge, color) => {
  apiRepository.initialSnapshot!.transactions.push({
    id: "tx_split_people",
    date: "2026-09-29",
    type: "split",
    description: "Two-person split",
    amount: 1000,
    accountId: "acc_hdfc",
    source: "manual",
    lines: [
      { ledgerId: "acc_hdfc", debit: 0, credit: 1000 },
      { ledgerId: "per_friends", debit: 700, credit: 0 },
      { ledgerId: "per_alex", debit: 300, credit: 0 },
    ],
  });
  mount(`/ledger?ledgerId=${ledgerId}&period=all`);
  const table = await screen.findByRole("table", { name: "Ledger" });
  const row = within(table).getByRole("button", { name: "Two-person split" }).closest("tr")!;
  const cells = within(row).getAllByRole("cell");
  expect(cells[3]).toHaveTextContent(badge);
  expect(cells[4].textContent).toBe(amount);
  expect(within(cells[4]).getByText(amount)).toHaveClass(color);
});

it.each([
  ["per_friends", "Transfer", "₹100.00", "text-jade-11"],
  ["per_alex", "Transfer", "₹100.00", "text-red-11"],
])("shows color-coded transfer amounts from %s's perspective", async (ledgerId, badge, amount, color) => {
  mount(`/ledger?ledgerId=${ledgerId}&period=all`);
  const table = await screen.findByRole("table", { name: "Ledger" });
  const row = within(table).getByRole("button", { name: "Shared settlement" }).closest("tr")!;
  const cells = within(row).getAllByRole("cell");
  expect(cells[3]).toHaveTextContent(badge);
  expect(cells[4].textContent).toBe(amount);
  expect(within(cells[4]).getByText(amount)).toHaveClass(color);
});

it("searches and sorts the selected split share rather than the full entry total", async () => {
  const transfer = apiRepository.initialSnapshot!.transactions.find((t) => t.id === "tx_transfer")!;
  transfer.amount = 800;
  transfer.lines = transfer.lines.map((line) => ({
    ...line,
    debit: line.debit > 0 ? 800 : 0,
    credit: line.credit > 0 ? 800 : 0,
  }));
  mount("/ledger?ledgerId=per_friends&period=all&sort=amount&order=asc");
  const table = await screen.findByRole("table", { name: "Ledger" });
  expect(
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[4].textContent),
  ).toEqual(["₹770.00", "₹800.00"]);
  const user = userEvent.setup();
  await user.type(screen.getByRole("searchbox", { name: "Search transactions" }), "770");
  expect(within(table).getByText("Shared dinner")).toBeInTheDocument();
  await user.clear(screen.getByRole("searchbox", { name: "Search transactions" }));
  await user.type(screen.getByRole("searchbox", { name: "Search transactions" }), "1000");
  expect(screen.queryByRole("table", { name: "Ledger" })).not.toBeInTheDocument();
});

it("retains full split totals and generic transfer badges in Transactions", async () => {
  mount("/transactions");
  const table = await screen.findByRole("table", { name: "Transactions" });
  const split = within(table).getByRole("button", { name: "Shared dinner" }).closest("tr")!;
  expect(within(split).getAllByRole("cell")[3].textContent).toBe("Split");
  expect(within(split).getAllByRole("cell")[4].textContent).toBe("₹1,000.00");
  const transfer = within(table).getByRole("button", { name: "Shared settlement" }).closest("tr")!;
  expect(within(transfer).getAllByRole("cell")[3].textContent).toBe("Transfer");
  expect(within(transfer).getAllByRole("cell")[4].textContent).toBe("₹100.00");
});

it.each([
  ["acc_hdfc", "Transfer", "₹100.00"],
  ["acc_kotak", "Transfer", "₹100.00"],
])("shows color-coded bank transfer amounts relative to %s", async (ledgerId, badge, amount) => {
  const transfer = apiRepository.initialSnapshot!.transactions.find((t) => t.id === "tx_transfer")!;
  transfer.accountId = "acc_hdfc";
  transfer.toAccountId = "acc_kotak";
  transfer.lines = [
    { ledgerId: "acc_hdfc", debit: 0, credit: 100 },
    { ledgerId: "acc_kotak", debit: 100, credit: 0 },
  ];
  mount(`/ledger?ledgerId=${ledgerId}&period=all`);
  const table = await screen.findByRole("table", { name: "Ledger" });
  const row = within(table).getByRole("button", { name: "Shared settlement" }).closest("tr")!;
  expect(within(row).getAllByRole("cell")[3]).toHaveTextContent(badge);
  expect(within(row).getAllByRole("cell")[4].textContent).toBe(amount);
});

it("opens the client ledger statement modal from a person's ledger, showing both debit and credit rows for bidirectional splits", async () => {
  apiRepository.initialSnapshot!.transactions.push({
    id: "tx_bidirectional_person",
    date: "2026-11-28",
    type: "split",
    description: "Scene Movie",
    amount: 473.8,
    accountId: "acc_kotak",
    source: "manual",
    lines: [
      { ledgerId: "acc_kotak", debit: 0, credit: 183.8 },
      { ledgerId: "per_alex", debit: 0, credit: 290 },
      { ledgerId: "exp_others", debit: 157.94, credit: 0 },
      { ledgerId: "per_alex", debit: 157.93, credit: 0 },
      { ledgerId: "per_friends", debit: 157.93, credit: 0 },
    ],
  });
  mount("/ledger?ledgerId=per_alex&period=all");
  await screen.findByRole("table", { name: "Ledger" });
  expect(screen.queryByRole("switch", { name: "Person’s view" })).not.toBeInTheDocument();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Person’s view" }));
  const dialog = await screen.findByRole("dialog", { name: "Alex · Client statement" });
  const statementTable = within(dialog).getByRole("table");
  const movieRows = within(statementTable)
    .getAllByRole("row")
    .filter((row) => within(row).queryByText("Scene Movie"));
  expect(movieRows).toHaveLength(2);
  expect(movieRows[0]).toHaveTextContent("₹290");
  expect(movieRows[1]).toHaveTextContent("₹158");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Ledger account or person" }));
  await user.click(screen.getByRole("option", { name: "HDFC" }));
  expect(screen.queryByRole("button", { name: "Person’s view" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Copy image" })).not.toBeInTheDocument();
});

it("copies every filtered entry in the selected person's POV with one click", async () => {
  const template = apiRepository.initialSnapshot!.transactions.find((entry) => entry.id === "tx_split")!;
  apiRepository.initialSnapshot!.transactions = Array.from({ length: 30 }, (_, index) => ({
    ...template,
    id: `image_${String(index).padStart(2, "0")}`,
    description: `Dinner ${index}`,
  }));
  const exporter = vi.spyOn(ledgerImage, "copyLedgerImage").mockResolvedValue();
  try {
    mount("/ledger?ledgerId=per_friends&period=all");
    const table = await screen.findByRole("table", { name: "Ledger" });
    expect(within(table).getAllByRole("row")).toHaveLength(26);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Copy image" }));
    expect(exporter).toHaveBeenCalledTimes(1);
    const statement = exporter.mock.calls[0][0];
    expect(statement).toMatchObject({
      name: "Friends",
      openingBalance: 0,
      period: "All time",
    });
    expect(statement.rows).toHaveLength(30);
    expect(statement.rows[0]).toMatchObject({ amount: -770, balance: -770 });
    expect(statement.rows[29]).toMatchObject({ amount: -770, balance: -23100 });
    await user.type(screen.getByRole("searchbox"), "Dinner 29");
    await user.click(screen.getByRole("button", { name: "Copy image" }));
    expect(exporter.mock.calls[1][0].rows).toHaveLength(1);
    expect(exporter.mock.calls[1][0].rows[0]).toMatchObject({
      description: "Dinner 29",
      amount: -770,
      balance: -23100,
    });
  } finally {
    exporter.mockRestore();
  }
});
