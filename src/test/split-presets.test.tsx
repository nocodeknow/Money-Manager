import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { InboxItem } from "../../shared/inbox";
import { AddTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { StoreProvider } from "../store";
import { memoryRepository } from "./fixtures/repository";

async function setup(amount = 990) {
  const item: InboxItem = {
    id: "10000000-0000-4000-8000-000000000001",
    date: "2026-10-03",
    accountId: "acc_hdfc",
    amount,
    direction: "debit",
    narrationHint: "Reference",
    receivedAt: "2026-10-04T00:00:00.000Z",
  };
  const repository = memoryRepository([item]);
  await repository.saveCategory(
    { id: "inc_gift_discount", kind: "income", name: "Gift Card Discount", parentId: null },
    true,
  );
  repository.initialSnapshot = await repository.loadSnapshot();
  const approve = vi.spyOn(repository, "approveInbox");
  const onClose = vi.fn();
  render(
    <StoreProvider repository={repository}>
      <AddTransactionDialog
        review={{ item, onApproved: vi.fn() }}
        initialType="split"
        onClose={onClose}
        toast={vi.fn()}
      />
    </StoreProvider>,
  );
  return { user: userEvent.setup(), approve, onClose };
}

it("starts with one To row and only applies presets when clicked in Split mode", async () => {
  const { user } = await setup();
  expect(screen.getByRole("button", { name: "To 1" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "To 2" })).toBeNull();
  expect(screen.queryByText("Wallet credit")).toBeNull();
  await user.click(screen.getByRole("radio", { name: "Expense" }));
  expect(screen.queryByRole("button", { name: "Gift Card" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Expense Split" })).toBeNull();
});

it("prefills gift credit and discount exactly, updates calculations, and posts balanced lines", async () => {
  const { user, approve, onClose } = await setup();
  await user.click(screen.getByRole("button", { name: "Gift Card" }));
  expect(screen.getByRole("button", { name: "From 1" })).toHaveTextContent("HDFC");
  expect(screen.getByRole("button", { name: "From 2" })).toHaveTextContent("Gift Card Discount");
  expect(screen.getByRole("textbox", { name: "From 2 amount (INR)" })).toHaveValue("10.00");
  expect(screen.getByRole("textbox", { name: "To 1 amount (INR)" })).toHaveValue("1000.00");
  expect(screen.getByRole("textbox", { name: "To 1 amount (INR)" })).toHaveAttribute("readonly");
  const paid = screen.getByRole("textbox", { name: "From 1 amount (INR)" });
  await user.clear(paid);
  await user.type(paid, "995.55");
  expect(screen.getByRole("textbox", { name: "From 2 amount (INR)" })).toHaveValue("4.45");
  await user.click(screen.getByRole("button", { name: "To 1" }));
  await user.click(screen.getByRole("option", { name: "Gift card" }));
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(approve).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      type: "split",
      lines: expect.arrayContaining([
        expect.objectContaining({ ledgerId: "acc_hdfc", credit: 995.55, debit: 0 }),
        expect.objectContaining({ ledgerId: "inc_gift_discount", credit: 4.45, debit: 0 }),
        expect.objectContaining({ ledgerId: "acc_amazon", debit: 1000, credit: 0 }),
      ]),
    }),
  );
});

it("uses no discount for an exact hundred and saves a normal transfer", async () => {
  const { user, approve, onClose } = await setup(1000);
  await user.click(screen.getByRole("button", { name: "Gift Card" }));
  expect(screen.queryByRole("button", { name: "From 2" })).toBeNull();
  expect(screen.getByRole("textbox", { name: "To 1 amount (INR)" })).toHaveValue("1000.00");
  expect(screen.getByText("No discount: this entry will be saved as a transfer.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "To 1" }));
  await user.click(screen.getByRole("option", { name: "Gift card" }));
  await user.keyboard("{Control>}{Enter}{/Control}");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(approve).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      type: "transfer",
      amount: 1000,
      accountId: "acc_hdfc",
      toAccountId: "acc_amazon",
    }),
  );
});

it("calculates a single group's remainder from my share and rejects an excessive share", async () => {
  const { user, approve, onClose } = await setup(1000);
  await user.click(screen.getByRole("button", { name: "Expense Split" }));
  const own = screen.getByRole("textbox", { name: "To 1 amount (INR)" });
  await user.type(own, "200");
  expect(screen.getByRole("textbox", { name: "To 2 amount (INR)" })).toHaveValue("800.00");
  await user.clear(own);
  await user.type(own, "1200");
  expect(screen.getByRole("textbox", { name: "To 2 amount (INR)" })).toHaveValue("");
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  expect(approve).not.toHaveBeenCalled();
  await user.clear(own);
  await user.type(own, "200");
  await user.click(screen.getByRole("button", { name: "To 1" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses › Others" }));
  await user.click(screen.getByRole("button", { name: "To 2" }));
  await user.click(screen.getByRole("option", { name: "Friends" }));
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(approve).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      type: "split",
      lines: expect.arrayContaining([
        expect.objectContaining({ ledgerId: "acc_hdfc", credit: 1000 }),
        expect.objectContaining({ ledgerId: "exp_others", debit: 200 }),
        expect.objectContaining({ ledgerId: "per_friends", debit: 800 }),
      ]),
    }),
  );
});

it("keeps payment focus while crossing exact-hundred boundaries and restoring discount", async () => {
  const { user } = await setup();
  await user.click(screen.getByRole("button", { name: "Gift Card" }));
  const paid = screen.getByRole("textbox", { name: "From 1 amount (INR)" });
  await user.clear(paid);
  await user.type(paid, "1000");
  expect(paid).toHaveValue("1000");
  expect(paid).toHaveFocus();
  expect(screen.queryByRole("button", { name: "From 2" })).toBeNull();
  await user.clear(paid);
  await user.type(paid, "999.99");
  expect(paid).toHaveFocus();
  expect(screen.getByRole("textbox", { name: "From 2 amount (INR)" })).toHaveValue("0.01");
  expect(screen.getByRole("textbox", { name: "To 1 amount (INR)" })).toHaveValue("1000.00");
});
