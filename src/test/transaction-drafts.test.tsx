import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AddTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { StoreProvider } from "../store";
import { inr, todayIST } from "../lib/format";
import { memoryRepository } from "./fixtures/repository";

async function choose(user: ReturnType<typeof userEvent.setup>, field: string, name: string) {
  await user.click(screen.getByRole("button", { name: field }));
  await user.type(screen.getByRole("combobox"), name);
  await user.keyboard("{Enter}");
}

it("formats all currency values with aligned two-decimal precision and preserves signs", () => {
  expect(inr(0)).toBe("₹0.00");
  expect(inr(123456)).toBe("₹1,23,456.00");
  expect(inr(50.5)).toBe("₹50.50");
  expect(inr(-50)).toBe("−₹50.00");
  expect(inr(50, { sign: true })).toBe("+₹50.00");
  expect(inr(99.999)).toBe("₹100.00");
});

it("swaps both transfer accounts and saves the reversed journal without changing the other fields", async () => {
  const repository = memoryRepository();
  const save = vi.spyOn(repository, "createTransaction");
  const close = vi.fn();
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <AddTransactionDialog initialType="transfer" onClose={close} toast={vi.fn()} />
    </StoreProvider>,
  );
  await choose(user, "From", "Alex");
  await choose(user, "To", "Friends");
  await user.type(screen.getByRole("textbox", { name: "Amount (INR)" }), "150.25");
  await user.type(screen.getByRole("textbox", { name: "Description (optional)" }), "Settlement");
  await user.click(screen.getByRole("button", { name: "Swap From / To" }));
  expect(screen.getByRole("button", { name: "From" })).toHaveTextContent("Friends");
  expect(screen.getByRole("button", { name: "To" })).toHaveTextContent("Alex");
  await user.click(screen.getByRole("button", { name: "Add transfer" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      date: todayIST(),
      description: "Settlement",
      amount: 150.25,
      accountId: "per_friends",
      toAccountId: "per_alex",
      lines: expect.arrayContaining([
        { ledgerId: "per_friends", credit: 150.25, debit: 0 },
        { ledgerId: "per_alex", debit: 150.25, credit: 0 },
      ]),
    }),
  );
});

it("retains accounts through all entry types and preserves extra split allocations on return", async () => {
  const user = userEvent.setup();
  render(
    <StoreProvider>
      <AddTransactionDialog onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  await choose(user, "Paid from", "Kotak");
  await user.click(screen.getByRole("radio", { name: "Income" }));
  expect(screen.getByRole("button", { name: "Received into" })).toHaveTextContent("Kotak");
  await user.click(screen.getByRole("radio", { name: "Expense" }));
  expect(screen.getByRole("button", { name: "Paid from" })).toHaveTextContent("Kotak");
  await user.click(screen.getByRole("radio", { name: "Transfer" }));
  await choose(user, "To", "Friends");
  await user.click(screen.getByRole("radio", { name: "Split" }));
  expect(screen.getByRole("button", { name: "From 1" })).toHaveTextContent("Kotak");
  expect(screen.getByRole("button", { name: "To 1" })).toHaveTextContent("Friends");
  await user.click(screen.getByRole("button", { name: "Add allocation" }));
  await choose(user, "To 2", "Others");
  await user.click(screen.getByRole("radio", { name: "Expense" }));
  expect(screen.getByRole("button", { name: "Paid from" })).toHaveTextContent("Kotak");
  await user.click(screen.getByRole("radio", { name: "Transfer" }));
  expect(screen.getByRole("button", { name: "From" })).toHaveTextContent("Kotak");
  expect(screen.getByRole("button", { name: "To" })).toHaveTextContent("Friends");
  await user.click(screen.getByRole("radio", { name: "Split" }));
  expect(screen.getByRole("button", { name: "To 2" })).toHaveTextContent("Others");
  await choose(user, "To 1", "Alex");
  await user.click(screen.getByRole("radio", { name: "Income" }));
  expect(screen.getByRole("button", { name: "Received into" })).toHaveTextContent("Alex");
  await user.click(screen.getByRole("radio", { name: "Split" }));
  expect(screen.getByRole("button", { name: "To 1" })).toHaveTextContent("Alex");
  expect(screen.getByRole("button", { name: "From 1" })).toHaveTextContent("Kotak");
  expect(screen.getByRole("button", { name: "To 2" })).toHaveTextContent("Others");
});

it("retains a newly selected income account as the split destination and when returning to expense", async () => {
  const user = userEvent.setup();
  render(
    <StoreProvider>
      <AddTransactionDialog initialType="income" onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  await choose(user, "Received into", "Kotak");
  await user.click(screen.getByRole("radio", { name: "Split" }));
  expect(screen.getByRole("button", { name: "To 1" })).toHaveTextContent("Kotak");
  expect(screen.getByRole("button", { name: "From 1" })).toHaveTextContent("Choose account");
  await user.click(screen.getByRole("radio", { name: "Expense" }));
  expect(screen.getByRole("button", { name: "Paid from" })).toHaveTextContent("Kotak");
  await user.click(screen.getByRole("radio", { name: "Income" }));
  expect(screen.getByRole("button", { name: "Received into" })).toHaveTextContent("Kotak");
  await user.click(screen.getByRole("radio", { name: "Expense" }));
  expect(screen.getByRole("button", { name: "Paid from" })).toHaveTextContent("Kotak");
});
