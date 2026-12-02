import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AddTransactionDialog, EditTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { seedTransactions } from "./fixtures/ledger";
import { StoreProvider, useLedgerStore } from "../store";
import { balancesAsOf } from "../lib/ledger";
import type { AppState } from "../state/store-model";
import type { Transaction, TxType } from "../types";
import { todayIST } from "../lib/format";

it.each([
  ["Friends", "per_friends", "Alex", "per_alex"],
  ["Alex", "per_alex", "Friends", "per_friends"],
])(
  "creates a transfer from %s to another person and updates only their balances",
  async (from, fromId, to, toId) => {
    let state: AppState;
    function Observer() {
      state = useLedgerStore().state;
      return null;
    }
    const close = vi.fn();
    const user = userEvent.setup();
    render(
      <StoreProvider>
        <Observer />
        <AddTransactionDialog initialType="transfer" onClose={close} toast={vi.fn()} />
      </StoreProvider>,
    );
    const today = todayIST();
    const before = balancesAsOf(state!.accounts, state!.people, state!.transactions, today);
    const choose = async (field: string, name: string) => {
      await user.click(screen.getByRole("button", { name: field }));
      await user.type(screen.getByRole("combobox"), name);
      await user.keyboard("{Enter}");
    };
    await choose("From", from);
    await choose("To", from);
    await user.type(screen.getByRole("textbox", { name: "Amount (INR)" }), "50");
    await user.click(screen.getByRole("button", { name: "Add transfer" }));
    expect(await screen.findByText("Source and destination must be different accounts.")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    await choose("To", to);
    await user.click(screen.getByRole("button", { name: "Add transfer" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const saved = state!.transactions.find(
      (tx) => !seedTransactions.some((original) => original.id === tx.id),
    );
    expect(saved).toMatchObject({ type: "transfer", accountId: fromId, toAccountId: toId, amount: 50 });
    expect(saved!.lines).toEqual(
      expect.arrayContaining([
        { ledgerId: fromId, credit: 50, debit: 0 },
        { ledgerId: toId, credit: 0, debit: 50 },
      ]),
    );
    const after = balancesAsOf(state!.accounts, state!.people, state!.transactions, today);
    expect(after.get(fromId)).toBeCloseTo(before.get(fromId)! - 50, 2);
    expect(after.get(toId)).toBeCloseTo(before.get(toId)! + 50, 2);
    for (const account of state!.accounts) expect(after.get(account.id)).toBe(before.get(account.id));
  },
);

it.each(["expense", "income", "transfer", "split"] as TxType[])(
  "opens a prefilled %s entry and saves it without duplicating the transaction",
  async (type) => {
    const original = seedTransactions.find(
      (tx) =>
        tx.type === type &&
        (type !== "transfer" || (tx.accountId.startsWith("per_") && tx.toAccountId?.startsWith("per_"))),
    )!;
    let updated: Transaction | undefined;
    let count = 0;
    function Observer() {
      const { state } = useLedgerStore();
      count = state.transactions.length;
      updated = state.transactions.find((tx) => tx.id === original.id);
      return null;
    }
    const close = vi.fn();
    const user = userEvent.setup();
    render(
      <StoreProvider>
        <Observer />
        <EditTransactionDialog id={original.id} onClose={close} toast={vi.fn()} />
      </StoreProvider>,
    );
    expect(screen.getByRole("dialog", { name: "Edit transaction" })).toBeInTheDocument();
    const description = screen.getByRole("textbox", {
      name:
        type === "expense"
          ? "Merchant / description"
          : type === "income"
            ? "Received from / description"
            : type === "transfer"
              ? "Description (optional)"
              : "Description",
    });
    expect(description).toHaveValue(original.description);
    if (type === "split") {
      const from = original.lines.filter((line) => line.credit > 0);
      const to = original.lines.filter((line) => line.debit > 0);
      from.forEach((line, index) =>
        expect(screen.getByRole("textbox", { name: `From ${index + 1} amount (INR)` })).toHaveValue(
          String(line.credit),
        ),
      );
      to.forEach((line, index) =>
        expect(screen.getByRole("textbox", { name: `To ${index + 1} amount (INR)` })).toHaveValue(
          String(line.debit),
        ),
      );
    } else expect(screen.getByRole("textbox", { name: "Amount (INR)" })).toHaveValue(String(original.amount));
    await user.clear(description);
    await user.type(description, "Updated entry");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(count).toBe(seedTransactions.length);
    expect(updated).toMatchObject({
      id: original.id,
      type,
      date: original.date,
      description: "Updated entry",
      source: original.source,
      amount: original.amount,
    });
    const ordered = (lines: Transaction["lines"]) =>
      [...lines].sort((a, b) => a.ledgerId.localeCompare(b.ledgerId));
    expect(ordered(updated!.lines)).toEqual(ordered(original.lines));
  },
);

it("cancelling an edit leaves the original transaction unchanged", async () => {
  const original = seedTransactions[0];
  let current: Transaction | undefined;
  function Observer() {
    current = useLedgerStore().state.transactions.find((tx) => tx.id === original.id);
    return null;
  }
  const close = vi.fn();
  const user = userEvent.setup();
  render(
    <StoreProvider>
      <Observer />
      <EditTransactionDialog id={original.id} onClose={close} toast={vi.fn()} />
    </StoreProvider>,
  );
  await user.clear(screen.getByRole("textbox", { name: "Description (optional)" }));
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  expect(current).toEqual(original);
});

it("editing a transfer amount replaces its journal and adjusts balances by the difference", async () => {
  const original = seedTransactions[0];
  let state: AppState;
  function Observer() {
    state = useLedgerStore().state;
    return null;
  }
  const close = vi.fn();
  const user = userEvent.setup();
  render(
    <StoreProvider>
      <Observer />
      <EditTransactionDialog id={original.id} onClose={close} toast={vi.fn()} />
    </StoreProvider>,
  );
  const before = balancesAsOf(state!.accounts, state!.people, state!.transactions, original.date);
  const amount = screen.getByRole("textbox", { name: "Amount (INR)" });
  await user.clear(amount);
  await user.type(amount, String(original.amount + 100));
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const after = balancesAsOf(state!.accounts, state!.people, state!.transactions, original.date);
  expect(after.get(original.accountId)!).toBeCloseTo(before.get(original.accountId)! - 100, 2);
  expect(after.get(original.toAccountId!)!).toBeCloseTo(before.get(original.toAccountId!)! + 100, 2);
  expect(state!.transactions.filter((tx) => tx.id === original.id)).toHaveLength(1);
});
