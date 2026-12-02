import { StrictMode, useState } from "react";
import { useInbox } from "../inbox-context";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { StoreProvider, useLedgerStore, useStoreActions } from "../store";
import { fixture } from "./fixtures/ledger";
import { memoryRepository } from "./fixtures/repository";

function LedgerConsumer() {
  const { state } = useLedgerStore();
  return (
    <span>
      {state.accounts.length} accounts · {state.transactions.length} transactions
    </span>
  );
}
it("waits for the API snapshot before showing ledger consumers", async () => {
  const repository = memoryRepository();
  repository.initialSnapshot = undefined;
  render(
    <StoreProvider repository={repository}>
      <LedgerConsumer />
    </StoreProvider>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Loading your ledger");
  expect(await screen.findByText("4 accounts · 4 transactions")).toBeInTheDocument();
});
it("shows a failed load and supports retry without falling back to demo data", async () => {
  const repository = memoryRepository();
  repository.initialSnapshot = undefined;
  repository.loadSnapshot = vi
    .fn()
    .mockRejectedValueOnce(new Error("Connection unavailable"))
    .mockResolvedValueOnce(structuredClone(fixture));
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <LedgerConsumer />
    </StoreProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Connection unavailable");
  expect(screen.queryByText("4 accounts · 4 transactions")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("4 accounts · 4 transactions")).toBeInTheDocument();
  expect(repository.loadSnapshot).toHaveBeenCalledTimes(2);
});

it("loads Inbox once at startup, keeps it across page remounts, and refreshes only on request", async () => {
  const repository = memoryRepository();
  const load = vi.spyOn(repository, "loadInbox");
  const user = userEvent.setup();
  function InboxProbe() {
    const { items, loading, refresh } = useInbox();
    return (
      <>
        <span>{loading ? "Syncing" : `${items.length} pending`}</span>
        <button onClick={() => void refresh()}>Refresh Inbox</button>
      </>
    );
  }
  function Pages() {
    const [show, setShow] = useState(false);
    return (
      <>
        <button onClick={() => setShow(!show)}>Toggle Inbox</button>
        {show && <InboxProbe />}
      </>
    );
  }
  render(
    <StrictMode>
      <StoreProvider repository={repository}>
        <Pages />
      </StoreProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  await user.click(screen.getByRole("button", { name: "Toggle Inbox" }));
  expect(await screen.findByText("0 pending")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Toggle Inbox" }));
  await user.click(screen.getByRole("button", { name: "Toggle Inbox" }));
  expect(load).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Refresh Inbox" }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
});

it("keeps ActionsContext identity stable across transaction edits", async () => {
  const repository = memoryRepository();
  const seenActions: ReturnType<typeof useStoreActions>[] = [];
  function ActionObserver() {
    const actions = useStoreActions();
    seenActions.push(actions);
    return (
      <button
        onClick={() =>
          void actions.addTransaction({
            date: "2026-09-29",
            type: "expense",
            amount: 10,
            description: "Coffee",
            categoryId: "exp_others",
            accountId: "acc_hdfc",
          })
        }
      >
        Add tx
      </button>
    );
  }
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <LedgerConsumer />
      <ActionObserver />
    </StoreProvider>,
  );
  await screen.findByText("4 accounts · 4 transactions");
  const countBefore = seenActions.length;
  await user.click(screen.getByRole("button", { name: "Add tx" }));
  await screen.findByText("4 accounts · 5 transactions");
  expect(seenActions[0]).toBe(seenActions[countBefore - 1]);
  expect(seenActions.every((entry) => entry === seenActions[0])).toBe(true);
});
