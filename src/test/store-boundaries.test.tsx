import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { StoreProvider, useLedgerStore } from "../store";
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
it("isolates injected initial snapshots between app instances", () => {
  const repository = memoryRepository();
  function Consumer() {
    return <span>{useLedgerStore().state.accounts[0].name}</span>;
  }
  const first = render(
    <StoreProvider repository={repository}>
      <Consumer />
    </StoreProvider>,
  );
  repository.initialSnapshot!.accounts[0].name = "Changed";
  expect(screen.getByText("HDFC")).toBeInTheDocument();
  first.unmount();
  render(
    <StoreProvider repository={repository}>
      <Consumer />
    </StoreProvider>,
  );
  expect(screen.getByText("Changed")).toBeInTheDocument();
});
