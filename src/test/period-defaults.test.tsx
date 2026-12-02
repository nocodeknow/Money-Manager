import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { monthLabel, todayIST } from "../lib/format";
import { defaultActivityMonth } from "../lib/ledger";
import { apiRepository } from "../data/repository";
import { createAppRouter } from "../router";

it.each([
  ["/", "Month"],
  ["/reports", "Report period"],
])("uses the default period on %s", async (path, label) => {
  render(<RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);
  expect(await screen.findByRole("button", { name: label })).toHaveTextContent(
    path === "/reports" ? "All time" : monthLabel("2026-09"),
  );
  expect(screen.queryByText(/No entries this month/)).not.toBeInTheDocument();
});

it("retains an explicit All time report period across tabs", async () => {
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: ["/reports?range=all"] }))}
    />,
  );
  expect(await screen.findByRole("button", { name: "Report period" })).toHaveTextContent("All time");
  await userEvent.setup().click(screen.getByRole("tab", { name: "Categories" }));
  expect(screen.getByRole("button", { name: "Report period" })).toHaveTextContent("All time");
});

it.each([
  ["/", "Month"],
  ["/reports", "Report period"],
])("respects an explicitly selected empty month on %s", async (path, label) => {
  const currentMonth = todayIST().slice(0, 7);
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: [`${path}?month=${currentMonth}`] }))}
    />,
  );
  expect(await screen.findByRole("button", { name: label })).toHaveTextContent(monthLabel(currentMonth));
  expect(screen.queryByText(/No entries this month/)).not.toBeInTheDocument();
});

it.each([
  ["/", "Month"],
  ["/reports", "Report period"],
])("defaults an empty ledger on %s to the current month", async (path, label) => {
  apiRepository.initialSnapshot!.transactions = [];
  render(<RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);
  expect(await screen.findByRole("button", { name: label })).toHaveTextContent(
    path === "/reports" ? "All time" : monthLabel(todayIST().slice(0, 7)),
  );
  expect(screen.queryByText(/No entries this month/)).not.toBeInTheDocument();
});

describe("defaultActivityMonth", () => {
  it("uses the current month when it has entries", () => {
    expect(defaultActivityMonth([{ date: "2026-10-31" }, { date: "2026-11-01" }], "2026-11-12")).toBe(
      "2026-11",
    );
  });
  it("skips empty months and future months regardless of transaction order", () => {
    expect(
      defaultActivityMonth(
        [{ date: "2026-01-03" }, { date: "2027-01-01" }, { date: "2026-09-20" }, { date: "2026-04-01" }],
        "2026-11-12",
      ),
    ).toBe("2026-09");
  });
  it("uses the current month when there are only future entries", () => {
    expect(defaultActivityMonth([{ date: "2027-01-01" }], "2026-11-12")).toBe("2026-11");
  });
});
