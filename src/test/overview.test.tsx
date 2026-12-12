import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { apiRepository } from "../data/repository";
import { monthLabel, todayIST } from "../lib/format";
import { flowsBetween, previousMonthToDate } from "../lib/ledger";
import { createAppRouter } from "../router";
import { makeTx } from "../state/store-model";

describe("previousMonthToDate", () => {
  it("uses the same day range of the previous month", () => {
    expect(previousMonthToDate("2026-12-05")).toEqual({ from: "2026-11-01", to: "2026-11-05" });
    expect(previousMonthToDate("2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-15" });
  });
  it("clamps to the end of a shorter previous month", () => {
    expect(previousMonthToDate("2026-03-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousMonthToDate("2024-03-30")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(previousMonthToDate("2026-07-31")).toEqual({ from: "2026-06-01", to: "2026-06-30" });
  });
});

it("flowsBetween only counts entries inside the inclusive date range", () => {
  const tx = (date: string, amount: number, id: string) =>
    makeTx(
      { type: "expense", date, description: "x", amount, accountId: "acc_hdfc", categoryId: "exp_daily" },
      id,
    );
  const txs = [tx("2026-11-01", 10, "tx_a"), tx("2026-11-05", 20, "tx_b"), tx("2026-11-06", 40, "tx_c")];
  expect(flowsBetween(txs, "2026-11-01", "2026-11-05")).toEqual({ income: 0, expense: 30, net: -30 });
});

it("hides archived accounts from Account balances and compares month to date with the same days last month", async () => {
  const snapshot = apiRepository.initialSnapshot!;
  snapshot.accounts = [
    ...snapshot.accounts,
    {
      id: "acc_closed",
      name: "Closed savings",
      kind: "bank",
      openingBalance: 999999,
      openedOn: "2026-04-01",
      archived: true,
    },
  ];
  const month = todayIST().slice(0, 7);
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: [`/?month=${month}`] }))}
    />,
  );
  const heading = await screen.findByText("Account balances");
  const card = heading.closest("section")!;
  expect(within(card).getByText("HDFC")).toBeInTheDocument();
  expect(within(card).queryByText("Closed savings")).not.toBeInTheDocument();

  const { from, to } = previousMonthToDate(todayIST());
  const range = `${Number(from.slice(8))}–${Number(to.slice(8))} ${monthLabel(from.slice(0, 7), true)}`;
  const income = screen.getByText("Income · month to date").closest("section")!;
  expect(income).toHaveTextContent(range);
  expect(income).not.toHaveTextContent("last month");
});
