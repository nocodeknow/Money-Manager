import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { createAppRouter } from "../router";
import { createApiRepository } from "../data/repository";
import { TransactionHistoryDialog } from "../features/transactions/transaction-history-dialog";
import { StoreProvider, useLedgerStore } from "../store";
import { memoryRepository } from "./fixtures/repository";
import { fixture } from "./fixtures/ledger";
import type { HistoryEntry, HistoryPage } from "../../shared/history";

const before = fixture.transactions.find((tx) => tx.type === "expense")!;
const after = { ...before, description: "Changed lunch", note: "New note" };
const entry: HistoryEntry = {
  id: 1,
  transactionId: before.id,
  action: "update",
  occurredAt: "2026-10-17T06:30:00.000Z",
  before,
  after,
  ledgerNames: { acc_hdfc: "HDFC", exp_others: "Others" },
  undoOf: null,
  canUndo: true,
  undoReason: null,
};
const page: HistoryPage = { entries: [entry], nextCursor: null, startedAt: "2026-10-17T06:00:00.000Z" };
function Description() {
  const { state } = useLedgerStore();
  return (
    <span>Current description: {state.transactions.find((tx) => tx.id === before.id)?.description}</span>
  );
}

it("opens the edit log from Transactions and explains when recording began", async () => {
  const user = userEvent.setup();
  render(
    <RouterProvider router={createAppRouter(createMemoryHistory({ initialEntries: ["/transactions"] }))} />,
  );
  await user.click(await screen.findByRole("button", { name: "Edit log" }));
  expect(await screen.findByRole("dialog", { name: "Transaction edit log" })).toBeInTheDocument();
  expect(await screen.findByText("No changes recorded yet.")).toBeInTheDocument();
  expect(screen.getByText(/Earlier changes are unavailable/)).toBeInTheDocument();
  expect(screen.getByText(/Keeps the last 30 days, up to 1,000 changes/)).toBeInTheDocument();
});

it("compares historical snapshots and confirms undo before updating the ledger", async () => {
  const repository = memoryRepository();
  repository.initialSnapshot!.transactions = fixture.transactions.map((tx) =>
    tx.id === before.id ? after : tx,
  );
  const load = vi.fn().mockResolvedValue(page);
  const undo = vi
    .fn()
    .mockRejectedValueOnce(new Error("A newer change exists. Refresh the edit log."))
    .mockResolvedValueOnce(structuredClone(fixture));
  repository.loadTransactionHistory = load;
  repository.undoTransactionChange = undo;
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Description />
      <TransactionHistoryDialog onClose={vi.fn()} />
    </StoreProvider>,
  );
  await user.click(await screen.findByRole("button", { name: /Changed lunch/ }));
  const oldValues = screen.getByRole("region", { name: "Before" });
  const newValues = screen.getByRole("region", { name: "After" });
  expect(within(oldValues).getByText("Lunch")).toBeInTheDocument();
  expect(within(newValues).getByText("Changed lunch")).toBeInTheDocument();
  expect(within(newValues).getByText("New note")).toBeInTheDocument();
  expect(within(oldValues).getByText("HDFC")).toBeInTheDocument();
  expect(screen.getAllByText(/12:00.*IST/).length).toBeGreaterThan(0);
  await user.click(screen.getByRole("button", { name: "Undo change" }));
  expect(undo).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Confirm undo" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("A newer change exists");
  expect(screen.getByText("Current description: Changed lunch")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Confirm undo" }));
  await waitFor(() => expect(screen.getByText("Current description: Lunch")).toBeInTheDocument());
  expect(await screen.findByRole("status")).toHaveTextContent("Change undone");
  expect(undo).toHaveBeenNthCalledWith(1, 1);
  expect(undo).toHaveBeenNthCalledWith(2, 1);
});

it("keeps old history readable, disables unsafe undo and paginates older entries", async () => {
  const repository = memoryRepository();
  const older = { ...entry, id: 2, canUndo: false, undoReason: "Before a ledger restore." };
  repository.loadTransactionHistory = vi
    .fn()
    .mockResolvedValueOnce({ ...page, entries: [older], nextCursor: 2 })
    .mockResolvedValueOnce({ ...page, entries: [entry] });
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <TransactionHistoryDialog onClose={vi.fn()} />
    </StoreProvider>,
  );
  await user.click(await screen.findByRole("button", { name: /Changed lunch/ }));
  expect(screen.getByText("Before a ledger restore.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Undo change" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Load older changes" }));
  expect(await screen.findAllByRole("button", { name: /Changed lunch/ })).toHaveLength(2);
  expect(repository.loadTransactionHistory).toHaveBeenLastCalledWith(2);
});

it("validates history responses and sends undo through the same-origin repository", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify(page)))
    .mockResolvedValueOnce(new Response(JSON.stringify(fixture)))
    .mockResolvedValueOnce(new Response(JSON.stringify({ entries: [{}] })));
  const repository = createApiRepository(fetcher);
  expect(await repository.loadTransactionHistory(42)).toEqual(page);
  expect(fetcher.mock.calls[0][0]).toBe("/api/transaction-history?cursor=42");
  expect(await repository.undoTransactionChange(1)).toEqual(fixture);
  expect(fetcher.mock.calls[1][0]).toBe("/api/transaction-history/1/undo");
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "POST", credentials: "same-origin", body: "{}" });
  await expect(repository.loadTransactionHistory()).rejects.toThrow();
});

it("renders bidirectional split lines on the same ledger without React key warnings", async () => {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const repository = memoryRepository();
  const splitTx = {
    ...before,
    id: "tx_bidir_split",
    type: "split" as const,
    description: "Bidirectional split",
    amount: 100,
    accountId: "acc_hdfc",
    categoryId: undefined,
    lines: [
      { ledgerId: "acc_hdfc", debit: 0, credit: 100 },
      { ledgerId: "acc_hdfc", debit: 30, credit: 0 },
      { ledgerId: "exp_others", debit: 70, credit: 0 },
    ],
  };
  repository.loadTransactionHistory = vi.fn().mockResolvedValue({
    ...page,
    entries: [
      {
        ...entry,
        transactionId: splitTx.id,
        action: "create",
        before: null,
        after: splitTx,
      },
    ],
  });
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <TransactionHistoryDialog onClose={vi.fn()} />
    </StoreProvider>,
  );
  await user.click(await screen.findByRole("button", { name: /Bidirectional split/ }));
  const afterRegion = screen.getByRole("region", { name: "After" });
  expect(within(afterRegion).getAllByText("HDFC")).toHaveLength(2);
  expect(errorSpy.mock.calls.flat().join(" ")).not.toContain("same key");
  errorSpy.mockRestore();
});
