import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AddTransactionDialog, EditTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { fmtDate } from "../lib/format";
import { NotificationProvider, useNotifications } from "../providers/notifications";
import { StoreProvider, useLedgerStore } from "../store";
import type { InboxItem } from "../../shared/inbox";
import type { HistoryEntry } from "../../shared/history";
import type { Transaction } from "../types";
import { fixture } from "./fixtures/ledger";
import { memoryRepository } from "./fixtures/repository";

const expense = fixture.transactions.find((tx) => tx.type === "expense")!;
const split = fixture.transactions.find((tx) => tx.type === "split")!;

function Observe({ id, onChange }: { id: string; onChange: (tx: Transaction | undefined) => void }) {
  onChange(useLedgerStore().state.transactions.find((tx) => tx.id === id));
  return null;
}

it("adds a note to a new expense", async () => {
  const repository = memoryRepository();
  const create = vi.spyOn(repository, "createTransaction");
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <AddTransactionDialog onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  await user.type(screen.getByRole("textbox", { name: "Amount (INR)" }), "42");
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses › Others" }));
  await user.type(screen.getByRole("textbox", { name: "Notes (optional)" }), "Receipt in drawer");
  await user.click(screen.getByRole("button", { name: "Add expense" }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0][0]).toMatchObject({ amount: 42, note: "Receipt in drawer" });
});

it("edits notes on simple and split transactions", async () => {
  const repository = memoryRepository();
  repository.updateTransaction = vi.fn(async (tx: Transaction) => tx);
  const user = userEvent.setup();
  let saved: Transaction | undefined;
  const { unmount } = render(
    <StoreProvider repository={repository}>
      <Observe id={expense.id} onChange={(tx) => (saved = tx)} />
      <EditTransactionDialog id={expense.id} onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  const notes = screen.getByRole("textbox", { name: "Notes (optional)" });
  expect(notes).toHaveValue("");
  // Optional notes never take initial focus away from the first blank required field.
  expect(notes).not.toHaveFocus();
  await user.type(notes, "Team lunch");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(saved?.note).toBe("Team lunch"));
  unmount();

  let savedSplit: Transaction | undefined;
  const splitRepository = memoryRepository();
  splitRepository.updateTransaction = vi.fn(async (tx: Transaction) => tx);
  render(
    <StoreProvider repository={splitRepository}>
      <Observe id={split.id} onChange={(tx) => (savedSplit = tx)} />
      <EditTransactionDialog id={split.id} onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  const splitNotes = screen
    .getAllByRole("textbox", { name: "Notes (optional)" })
    .find((element) => !element.closest("[hidden]"))!;
  await user.type(splitNotes, "Friends owe their share");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(savedSplit?.note).toBe("Friends owe their share"));
});

const review: InboxItem = {
  id: "10000000-0000-4000-8000-000000000009",
  date: "2026-09-26",
  amount: 10.01,
  accountId: "acc_hdfc",
  direction: "debit",
  narrationHint: "",
  receivedAt: "2026-10-04T00:00:00.000Z",
  reconciledThrough: "2026-09-30",
};

it("shows review dates in display format and omits empty descriptions from the toast", async () => {
  const toast = vi.fn();
  const user = userEvent.setup();
  render(
    <StoreProvider repository={memoryRepository([review])}>
      <AddTransactionDialog
        review={{ item: review, onApproved: vi.fn() }}
        initialType="expense"
        onClose={vi.fn()}
        toast={toast}
      />
    </StoreProvider>,
  );
  expect(
    screen.getByText(new RegExp(`reconciled books through ${fmtDate("2026-09-30")}`)),
  ).toBeInTheDocument();
  expect(screen.getByText(`Lunch · ${fmtDate("2026-09-26")} · ₹10.01`)).toBeInTheDocument();
  expect(screen.queryByText(/2026-09-30/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses › Others" }));
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Expense approved · ₹10.01", "success"));
});

it("undoes a delete through the edit log so the original source is preserved", async () => {
  const repository = memoryRepository();
  const deleteEntry: HistoryEntry = {
    id: 7,
    transactionId: expense.id,
    action: "delete",
    occurredAt: "2026-10-17T06:30:00.000Z",
    before: expense,
    after: null,
    ledgerNames: {},
    undoOf: null,
    canUndo: true,
    undoReason: null,
  };
  repository.loadTransactionHistory = vi.fn(async () => ({
    entries: [deleteEntry],
    nextCursor: null,
    startedAt: "2026-10-17T06:00:00.000Z",
  }));
  const undo = vi.fn(async () => structuredClone(fixture));
  repository.undoTransactionChange = undo;
  const create = vi.spyOn(repository, "createTransaction");
  const user = userEvent.setup();
  let current: Transaction | undefined = expense;
  function Harness() {
    const toast = useNotifications();
    return <EditTransactionDialog id={expense.id} onClose={vi.fn()} toast={toast} />;
  }
  render(
    <NotificationProvider>
      <StoreProvider repository={repository}>
        <Observe id={expense.id} onChange={(tx) => (current = tx)} />
        <Harness />
      </StoreProvider>
    </NotificationProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Delete transaction" }));
  await waitFor(() => expect(current).toBeUndefined());
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(undo).toHaveBeenCalledWith(7));
  expect(create).not.toHaveBeenCalled();
  await waitFor(() => expect(current).toMatchObject({ id: expense.id, source: "import" }));
  expect(await screen.findByText("Transaction restored")).toBeInTheDocument();
});
