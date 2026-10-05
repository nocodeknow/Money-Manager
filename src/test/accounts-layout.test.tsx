import { render, screen, within } from "@testing-library/react";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { expect, it } from "vitest";
import { createAppRouter } from "../router";

it("shows net worth first and reverses preview rows without changing their running balances", async () => {
  render(
    <RouterProvider
      router={createAppRouter(createMemoryHistory({ initialEntries: ["/accounts?selected=acc_hdfc"] }))}
    />,
  );
  await screen.findByRole("heading", { name: "Accounts & people" });
  const table = await screen.findByRole("table", { name: "HDFC ledger" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent("Lunch");
  expect(rows[0]).toHaveTextContent("₹19,989.99");
  expect(rows[1]).toHaveTextContent("Earnings");
  expect(rows[1]).toHaveTextContent("₹20,000");
  expect(screen.queryByText("Current balance")).toBeNull();
  expect(screen.queryByText("Opening balance", { exact: true })).toBeNull();
  const main = screen.getByRole("main");
  expect(main.textContent!.indexOf("Net worth")).toBeLessThan(main.textContent!.indexOf("Accounts & cash"));
  expect(screen.getByText(/Newest first/)).toBeInTheDocument();
});
