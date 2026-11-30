import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { createApiRepository } from "../data/repository";
import { AddTransactionDialog, EditTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { AddLedgerDialog } from "../features/transactions/add-ledger-dialog";
import { StoreProvider, useLedgerStore } from "../store";
import { NotificationProvider, useNotifications } from "../providers/notifications";
import type { Transaction } from "../types";
import { fixture } from "./fixtures/ledger";
import { memoryRepository } from "./fixtures/repository";
import { normalizeSnapshot } from "../../shared/snapshot";
import {
  ledgerCatalogSchema,
  transactionResponseSchema,
  transactionWriteSchema,
} from "../../shared/contracts";

function Count() {
  return <span>Saved entries: {useLedgerStore().state.transactions.length}</span>;
}
it("retains the form and ledger on a failed save, then retries with the same ID", async () => {
  const repository = memoryRepository();
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  const save = vi
    .fn()
    .mockRejectedValueOnce(new Error("Connection interrupted"))
    .mockImplementationOnce(async (tx: Transaction) => tx);
  repository.updateTransaction = save;
  const close = vi.fn(),
    toast = vi.fn();
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Count />
      <EditTransactionDialog id={original.id} onClose={close} toast={toast} />
    </StoreProvider>,
  );
  const description = screen.getByRole("textbox", { name: "Merchant / description" });
  await user.clear(description);
  await user.type(description, "Changed draft");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Connection interrupted");
  expect(description).toHaveValue("Changed draft");
  expect(close).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
  expect(screen.getByText("Saved entries: 4")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0].id).toBe(save.mock.calls[1][0].id);
  expect(toast).toHaveBeenCalledOnce();
});
it("does not close or change state until a new entry has been confirmed by the API", async () => {
  const repository = memoryRepository();
  let confirm!: (tx: Transaction) => void;
  let submitted!: Transaction;
  repository.createTransaction = vi.fn((tx: Transaction) => {
    submitted = tx;
    return new Promise<Transaction>((resolve) => {
      confirm = resolve;
    });
  });
  const user = userEvent.setup(),
    close = vi.fn(),
    toast = vi.fn();
  render(
    <StoreProvider repository={repository}>
      <Count />
      <AddTransactionDialog onClose={close} toast={toast} />
    </StoreProvider>,
  );
  await user.type(screen.getByRole("textbox", { name: "Amount (INR)" }), "100");
  await user.type(screen.getByLabelText("Merchant / description"), "Pending save");
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.type(screen.getByRole("combobox"), "Others");
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("button", { name: "Add expense" }));
  await waitFor(() => expect(repository.createTransaction).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  expect(screen.getByRole("textbox", { name: "Amount (INR)" })).toBeDisabled();
  expect(screen.getByText("Saved entries: 4")).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
  await act(async () => {
    confirm(submitted);
  });
  expect(screen.getByText("Saved entries: 5")).toBeInTheDocument();
  expect(close).toHaveBeenCalledOnce();
});
it("deletes immediately without confirmation, surfaces failures, and offers a 5-second undo", async () => {
  const repository = memoryRepository();
  const remove = vi
    .fn()
    .mockRejectedValueOnce(new Error("Delete unavailable"))
    .mockResolvedValueOnce(undefined);
  const restore = vi.fn(async (tx: Transaction) => tx);
  repository.deleteTransaction = remove;
  repository.createTransaction = restore;
  const original = fixture.transactions.find((tx) => tx.type === "expense")!;
  const user = userEvent.setup(),
    close = vi.fn();
  function Harness() {
    const toast = useNotifications();
    return <EditTransactionDialog id={original.id} onClose={close} toast={toast} />;
  }
  render(
    <NotificationProvider>
      <StoreProvider repository={repository}>
        <Count />
        <Harness />
      </StoreProvider>
    </NotificationProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Delete transaction" }));
  expect(remove).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole("alert")).toHaveTextContent("Delete unavailable");
  expect(screen.getByText("Saved entries: 4")).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Delete transaction" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(screen.getByText("Saved entries: 3")).toBeInTheDocument();
  const undoButton = await screen.findByRole("button", { name: "Undo" });
  await user.click(undoButton);
  await waitFor(() => expect(restore).toHaveBeenCalledWith(original));
  expect(screen.getByText("Saved entries: 4")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});
it("auto-dismisses undo notifications after 5 seconds", () => {
  vi.useFakeTimers();
  try {
    const onUndo = vi.fn();
    function Trigger() {
      const toast = useNotifications();
      return (
        <button
          type="button"
          onClick={() =>
            toast("Transaction deleted", "success", { action: { label: "Undo", onClick: onUndo } })
          }
        >
          Trigger
        </button>
      );
    }
    render(
      <NotificationProvider>
        <Trigger />
      </NotificationProvider>,
    );
    act(() => {
      screen.getByRole("button", { name: "Trigger" }).click();
    });
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});
it("supports Ctrl+Z to undo while the toast is visible and stops after 5 seconds", async () => {
  vi.useFakeTimers();
  try {
    const onUndo = vi.fn();
    function Trigger() {
      const toast = useNotifications();
      return (
        <div>
          <input aria-label="Search" />
          <button
            type="button"
            onClick={() =>
              toast("Transaction deleted", "success", { action: { label: "Undo", onClick: onUndo } })
            }
          >
            Trigger
          </button>
        </div>
      );
    }
    render(
      <NotificationProvider>
        <Trigger />
      </NotificationProvider>,
    );
    act(() => {
      screen.getByRole("button", { name: "Trigger" }).click();
    });
    // Ctrl+Z inside an input should not trigger toast undo.
    const input = screen.getByLabelText("Search");
    input.focus();
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    });
    expect(onUndo).not.toHaveBeenCalled();

    // Ctrl+Z outside inputs triggers undo and dismisses the toast.
    input.blur();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    // After 5 seconds, Ctrl+Z no longer triggers undo.
    act(() => {
      screen.getByRole("button", { name: "Trigger" }).click();
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });
    expect(onUndo).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
it("checks HTTP failures and malformed snapshots at the repository boundary", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify(fixture)))
    .mockResolvedValueOnce(new Response('{"error":"Save refused"}', { status: 409 }))
    .mockResolvedValueOnce(new Response('{"wrong":"shape"}'))
    .mockRejectedValueOnce(new TypeError("Offline"));
  const repository = createApiRepository(fetcher);
  expect(await repository.loadSnapshot()).toEqual(fixture);
  await expect(repository.createTransaction(fixture.transactions[0])).rejects.toThrow("Save refused");
  expect(fetcher.mock.calls[1][0]).toBe("/api/transactions");
  const body = JSON.parse(String(fetcher.mock.calls[1][1]?.body));
  expect(body).not.toHaveProperty("source");
  expect(body).not.toHaveProperty("amount");
  await expect(repository.loadSnapshot()).rejects.toThrow("invalid snapshot");
  await expect(repository.loadSnapshot()).rejects.toThrow("Check the connection");
});

it("preserves restored text after reloads and catalog responses while trimming new writes", async () => {
  const restored = normalizeSnapshot(structuredClone(fixture));
  restored.accounts[0].name = "  Savings  ";
  restored.accounts[0].detail = "  Original detail\n";
  restored.people[0].name = "  Friend  ";
  restored.categories[0].name = "  Original category  ";
  restored.transactions[0].description = "  Original description  ";
  restored.transactions[0].note = "\n  Original note\n";
  const repository = createApiRepository(
    vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(restored))),
  );
  expect(await repository.loadSnapshot()).toEqual(restored);
  const { accounts, people, categories } = restored;
  expect(ledgerCatalogSchema.parse({ accounts, people, categories })).toEqual({
    accounts,
    people,
    categories,
  });
  const tx = restored.transactions[0];
  expect(transactionResponseSchema.parse(tx)).toEqual(tx);
  const parsed = transactionWriteSchema.parse({
    id: tx.id,
    date: tx.date,
    type: tx.type,
    description: tx.description,
    note: tx.note,
    accountId: tx.accountId,
    toAccountId: tx.toAccountId,
    lines: tx.lines,
  });
  expect(parsed.description).toBe("Original description");
  expect(parsed.note).toBe("Original note");
});

it("rejects fractional paise in an opening balance and retains a failed account draft", async () => {
  const repository = memoryRepository();
  repository.createAccount = vi
    .fn()
    .mockRejectedValueOnce(new Error("Account save unavailable"))
    .mockImplementationOnce(async (account) => account);
  const user = userEvent.setup(),
    close = vi.fn();
  render(
    <StoreProvider repository={repository}>
      <AddLedgerDialog mode="account" onClose={close} toast={vi.fn()} />
    </StoreProvider>,
  );
  await user.type(screen.getByLabelText("Name"), "New savings");
  const opening = screen.getByLabelText("Opening balance (₹)");
  await user.clear(opening);
  await user.type(opening, "1.001");
  await user.click(screen.getByRole("button", { name: "Add account" }));
  expect(await screen.findByText(/opening balance.*at most two decimal places/)).toBeInTheDocument();
  expect(repository.createAccount).not.toHaveBeenCalled();
  await user.clear(opening);
  await user.type(opening, "1.01");
  await user.click(screen.getByRole("button", { name: "Add account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Account save unavailable");
  expect(screen.getByLabelText("Name")).toHaveValue("New savings");
  expect(close).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Add account" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const save = vi.mocked(repository.createAccount);
  expect(save.mock.calls[0][0].id).toBe(save.mock.calls[1][0].id);
  expect(save.mock.calls[1][0].openingBalance).toBe(1.01);
});

it("clears large Inbox selections using bounded ID batches without widening a retry", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  const repository = createApiRepository(fetcher);
  const ids = Array.from({ length: 1001 }, () => crypto.randomUUID());
  await repository.clearInbox(ids);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(
    fetcher.mock.calls.map(([url, init]) => ({
      url,
      method: init?.method,
      body: JSON.parse(String(init?.body)),
    })),
  ).toEqual([
    { url: "/api/inbox", method: "DELETE", body: { ids: ids.slice(0, 1000) } },
    { url: "/api/inbox", method: "DELETE", body: { ids: ids.slice(1000) } },
  ]);
  fetcher.mockClear();
  await repository.clearInbox([]);
  expect(fetcher).not.toHaveBeenCalled();
});
