import { render, screen, within } from "@testing-library/react";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { apiRepository } from "../data/repository";
import { makeTx } from "../state/store-model";
import { accountIconSource } from "../lib/account-icons";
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
  // Clicking the balance cell opens the same transaction as its category/description button.
  await userEvent.setup().click(within(rows[0]).getAllByRole("cell")[3]);
  const editor = await screen.findByRole("dialog", { name: "Edit transaction" });
  expect(within(editor).getByRole("textbox", { name: "Merchant / description" })).toHaveValue("Lunch");
});

it.each([
  ["/accounts?selected=acc_hdfc", "HDFC ledger"],
  ["/ledger?ledgerId=acc_hdfc&period=all", "Ledger"],
])("shows counterpart bank artwork and keeps row editing in %s", async (path, tableName) => {
  const snapshot = apiRepository.initialSnapshot!;
  snapshot.transactions.push(
    makeTx(
      {
        type: "transfer",
        date: "2026-09-29",
        amount: 25,
        accountId: "acc_hdfc",
        toAccountId: "acc_kotak",
        description: "Test bank transfer",
        source: "manual",
      },
      "tx_bank_artwork",
    ),
  );
  render(<RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);
  const table = await screen.findByRole("table", { name: tableName });
  const row = within(table).getByRole("button", { name: /Kotak/ }).closest("tr")!;
  const artwork = row.querySelector("img");
  expect(artwork).not.toBeNull();
  expect(artwork).toHaveAttribute(
    "src",
    accountIconSource(snapshot.accounts.find((account) => account.id === "acc_kotak")!),
  );
  expect(within(row).getAllByRole("cell")[1]).not.toHaveTextContent("HDFC");
  await userEvent.setup().click(within(row).getAllByRole("cell")[0]);
  const editor = await screen.findByRole("dialog", { name: "Edit transaction" });
  expect(within(editor).getByRole("textbox", { name: "Description (optional)" })).toHaveValue(
    "Test bank transfer",
  );
});
