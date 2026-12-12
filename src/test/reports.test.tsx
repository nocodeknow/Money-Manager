import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { createAppRouter } from "../router";
import { monthLabel, todayIST } from "../lib/format";
import { apiRepository } from "../data/repository";

it("offers individual months and All time in Reports", async () => {
  const user = userEvent.setup();
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/reports?range=6"] }));
  render(<RouterProvider router={router} />);
  await user.click(await screen.findByRole("button", { name: "Report period" }));
  const options = screen.getAllByRole("option");
  expect(options[0]).toHaveTextContent("All time");
  expect(options.some((option) => option.textContent === monthLabel(todayIST().slice(0, 7)))).toBe(true);
  expect(screen.queryByText(/Last [36] months/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("option", { name: monthLabel("2026-09") }));
  expect(router.state.location.search.month).toBe("2026-09");
});

it("does not repeat leaf categories as their own breakdown", async () => {
  apiRepository.initialSnapshot!.categories = apiRepository
    .initialSnapshot!.categories.filter((category) => category.id !== "exp_daily")
    .map((category) => ({ ...category, parentId: null }));
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: ["/reports?tab=categories&range=all"] }))}
    />,
  );
  const heading = await screen.findByText("Where your money went");
  const card = heading.closest("section") ?? heading.parentElement!.parentElement!;
  expect(within(card as HTMLElement).queryByText(/direct entries/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Expand all" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Biggest categories" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Earnings ₹/)).not.toBeInTheDocument();
});

it("keeps trend charts and the monthly table all time while totals and breakdowns follow the selected month", async () => {
  const user = userEvent.setup();
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: ["/reports?month=2026-04"] }))}
    />,
  );
  const chart = await screen.findByRole("img", { name: /Monthly income, expenses and net savings for/ });
  const chartMonths = within(chart)
    .getAllByRole("img")
    .map((point) => point.getAttribute("aria-label"));
  expect(chartMonths.length).toBeGreaterThan(1);
  expect(chartMonths.some((label) => label?.startsWith(`${monthLabel("2026-09")}: income ₹10,000`))).toBe(
    true,
  );
  const incomeCard = screen.getByText("Total income").closest("section")!;
  expect(incomeCard).toHaveTextContent("₹0.00");
  const monthlyTable = within(screen.getByText("Month by month").closest("section")!).getByRole("table");
  expect(within(monthlyTable).getByText(monthLabel("2026-04"))).toBeInTheDocument();
  expect(within(monthlyTable).getByText(monthLabel("2026-09"))).toBeInTheDocument();
  const tableRows = within(monthlyTable).getAllByRole("row");
  expect(tableRows[1]).toHaveTextContent(monthLabel("2026-04"));
  expect(tableRows[tableRows.length - 2]).toHaveTextContent(monthLabel(todayIST().slice(0, 7)));
  const totals = within(tableRows[tableRows.length - 1]).getAllByRole("cell");
  expect(totals[0]).toHaveTextContent(`Total · ${chartMonths.length} months`);
  expect(totals[1]).toHaveTextContent("₹10,000.00");
  expect(totals[2]).toHaveTextContent("₹240.01");
  expect(totals[3]).toHaveTextContent("₹9,759.99");
  expect(totals[4]).toHaveTextContent("97.6%");

  await user.click(screen.getByRole("button", { name: "Report period" }));
  await user.click(screen.getByRole("option", { name: monthLabel("2026-09") }));
  expect(incomeCard).toHaveTextContent("₹10,000");
  expect(within(monthlyTable).getAllByRole("row")).toHaveLength(tableRows.length);
  expect(totals[1]).toHaveTextContent("₹10,000.00");
  expect(
    within(chart)
      .getAllByRole("img")
      .map((point) => point.getAttribute("aria-label")),
  ).toEqual(chartMonths);

  await user.click(screen.getByRole("tab", { name: "Accounts & net worth" }));
  const netWorth = screen.getByRole("img", { name: "Net worth at the end of each month" });
  expect(within(netWorth).getAllByRole("img")).toHaveLength(chartMonths.length);
  expect(
    within(netWorth).getByRole("img", { name: new RegExp(`^${monthLabel("2026-04")}: net worth`) }),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("tab", { name: "Categories" }));
  expect(screen.queryByText("No expenses in this period.")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Report period" }));
  await user.click(screen.getByRole("option", { name: monthLabel("2026-04") }));
  expect(screen.getByText("No expenses in this period.")).toBeInTheDocument();
});

it("offers Indian financial years and quarters, persisting them in the URL", async () => {
  const user = userEvent.setup();
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/reports?month=2026-04"] }));
  render(<RouterProvider router={router} />);
  await user.click(await screen.findByRole("button", { name: "Report period" }));
  expect(screen.getByRole("option", { name: "Q2 FY 2026-27 (Jul–Sep 2026)" })).toBeInTheDocument();
  await user.click(screen.getByRole("option", { name: "FY 2026-27" }));
  expect(router.state.location.search.fy).toBe("2026-27");
  expect(router.state.location.search.month).toBeUndefined();
  expect(screen.getByText("Total income").closest("section")!).toHaveTextContent("₹10,000");
  expect(screen.getByText("Month by month").closest("section")!).toHaveTextContent("FY 2026-27");

  await user.click(screen.getByRole("button", { name: "Report period" }));
  await user.click(screen.getByRole("option", { name: "Q1 FY 2026-27 (Apr–Jun 2026)" }));
  expect(router.state.location.search.fy).toBe("2026-27-Q1");
  expect(screen.getByText("Total income").closest("section")!).toHaveTextContent("₹0.00");
  const table = within(screen.getByText("Month by month").closest("section")!).getByRole("table");
  expect(within(table).getAllByRole("row")).toHaveLength(5); // header + Apr, May, Jun + total
});

it("falls back to All time for a financial year outside the tracked range", async () => {
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: ["/reports?fy=2001-02"] }))}
    />,
  );
  expect(await screen.findByRole("button", { name: "Report period" })).toHaveTextContent("All time");
});
