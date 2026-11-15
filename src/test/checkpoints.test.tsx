import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { CheckpointProvider, CheckpointsCard } from "../features/checkpoints/checkpoints";
import { StoreProvider, useLedgerStore } from "../store";
import { createApiRepository } from "../data/repository";
import { memoryRepository } from "./fixtures/repository";
import { fixture } from "./fixtures/ledger";
import { EditTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { fmtDate } from "../lib/format";
import { confirmCheckpoint } from "../lib/checkpoint-confirmation";

const checkpoint = {
  id: "d04f9643-aa13-4c9e-b071-bcda347faaf1",
  date: "2026-09-30",
  createdAt: "2026-10-01T00:00:00Z",
  invalidatedAt: null,
  invalidatedFrom: null,
};
const warning = {
  token: "test-confirmation",
  affectedDate: "2026-09-26",
  currentDate: "2026-09-30",
  rollbackDate: "2026-09-20",
  invalidatedCount: 1,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

it("requires a reviewed date and acknowledgement before marking a checkpoint", async () => {
  const repository = memoryRepository();
  repository.loadCheckpoints = vi.fn().mockResolvedValue({ checkpoints: [], revision: 7 });
  repository.createCheckpoint = vi.fn(async (input) => {
    const page = { checkpoints: [{ ...checkpoint, id: input.id, date: input.date }], revision: 8 };
    repository.loadCheckpoints = vi.fn().mockResolvedValue(page);
    return page;
  });
  render(
    <StoreProvider repository={repository}>
      <CheckpointProvider>
        <CheckpointsCard />
      </CheckpointProvider>
    </StoreProvider>,
  );
  const user = userEvent.setup();
  const mark = screen.getByRole("button", { name: "Mark checkpoint" });
  expect(mark).toBeDisabled();
  await screen.findByText("Your books have no active checkpoint.");
  fireEvent.change(screen.getByLabelText("Reconciled through"), { target: { value: "2026-09-30" } });
  const checklist = screen.getByRole("region", { name: "Balance checklist" });
  for (const checkbox of within(checklist).getAllByRole("checkbox")) await user.click(checkbox);
  expect(checklist).toHaveTextContent("6 of 6 checked");
  expect(repository.createCheckpoint).not.toHaveBeenCalled();
  await user.click(screen.getByRole("checkbox", { name: /I have reviewed the books/ }));
  await waitFor(() => expect(mark).toBeEnabled());
  await user.click(mark);
  expect(repository.createCheckpoint).toHaveBeenCalledExactlyOnceWith({
    id: expect.any(String),
    date: "2026-09-30",
    expectedRevision: 7,
  });
  expect(await screen.findByRole("status")).toHaveTextContent(
    `Books reconciled through ${fmtDate("2026-09-30")}`,
  );
  expect(screen.getByText("Current checkpoint")).toBeInTheDocument();
  for (const checkbox of screen.getAllByRole("checkbox")) expect(checkbox).not.toBeChecked();
});

it("shows inclusive balances for the selected date and resets ticks when the date changes", async () => {
  render(
    <StoreProvider repository={memoryRepository()}>
      <CheckpointProvider>
        <CheckpointsCard />
      </CheckpointProvider>
    </StoreProvider>,
  );
  const user = userEvent.setup();
  await screen.findByText("Your books have no active checkpoint.");
  const date = screen.getByLabelText("Reconciled through");
  fireEvent.change(date, { target: { value: "2026-09-26" } });
  let checklist = screen.getByRole("region", { name: "Balance checklist" });
  expect(checklist).toHaveTextContent("Balances on 26-09-2026");
  const hdfc = within(checklist).getByRole("checkbox", { name: "Check HDFC balance" });
  expect(hdfc.closest("li")).toHaveTextContent("₹19,989.99");
  expect(
    within(checklist).getByRole("checkbox", { name: "Check Kotak balance" }).closest("li"),
  ).toHaveTextContent("₹1,000.00");
  expect(
    within(checklist).getByRole("checkbox", { name: "Check Alex balance" }).closest("li"),
  ).toHaveTextContent("₹100.00You owe");
  await user.click(hdfc);
  expect(checklist).toHaveTextContent("1 of 6 checked");
  await user.keyboard(" ");
  expect(hdfc).not.toBeChecked();
  await user.click(hdfc);

  fireEvent.change(date, { target: { value: "2026-09-27" } });
  checklist = screen.getByRole("region", { name: "Balance checklist" });
  expect(checklist).toHaveTextContent("0 of 6 checked");
  expect(
    within(checklist).getByRole("checkbox", { name: "Check Kotak balance" }).closest("li"),
  ).toHaveTextContent("₹0.00");
  expect(
    within(checklist).getByRole("checkbox", { name: "Check Friends balance" }).closest("li"),
  ).toHaveTextContent("₹770.00Owed to you");
  fireEvent.change(date, { target: { value: "2026-09-26" } });
  expect(screen.getByRole("checkbox", { name: "Check HDFC balance" })).not.toBeChecked();
});

it("includes zero-balance active ledgers and historical archived balances, excluding later openings", async () => {
  const repository = memoryRepository();
  repository.initialSnapshot!.accounts.push(
    { id: "acc_later", name: "Later account", kind: "bank", openedOn: "2026-10-01", openingBalance: 50 },
    {
      id: "acc_old",
      name: "Archived balance",
      kind: "bank",
      openedOn: "2026-04-01",
      openingBalance: 20,
      archived: true,
    },
    {
      id: "acc_empty",
      name: "Archived zero",
      kind: "bank",
      openedOn: "2026-04-01",
      openingBalance: 0,
      archived: true,
    },
  );
  repository.initialSnapshot!.people.push({
    id: "per_later",
    name: "Later person",
    openedOn: "2026-10-01",
    openingBalance: 0,
  });
  render(
    <StoreProvider repository={repository}>
      <CheckpointProvider>
        <CheckpointsCard />
      </CheckpointProvider>
    </StoreProvider>,
  );
  await screen.findByText("Your books have no active checkpoint.");
  fireEvent.change(screen.getByLabelText("Reconciled through"), { target: { value: "2026-09-26" } });
  expect(screen.getByRole("checkbox", { name: "Check IDFC balance" })).toBeInTheDocument();
  expect(
    screen.getByRole("checkbox", { name: "Check Archived balance balance" }).closest("li"),
  ).toHaveTextContent("₹20.00");
  expect(screen.queryByRole("checkbox", { name: "Check Archived zero balance" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Check Later account balance" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Check Later person balance" })).not.toBeInTheDocument();
});

it("keeps the checklist optional and resets review after refresh or a ledger change", async () => {
  function LedgerChange() {
    const { addTransaction } = useLedgerStore();
    return (
      <button
        onClick={() =>
          void addTransaction({
            type: "expense",
            date: "2026-09-26",
            amount: 10,
            description: "Another expense",
            accountId: "acc_hdfc",
            categoryId: "exp_others",
          })
        }
      >
        Post expense
      </button>
    );
  }
  render(
    <StoreProvider repository={memoryRepository()}>
      <CheckpointProvider>
        <CheckpointsCard />
        <LedgerChange />
      </CheckpointProvider>
    </StoreProvider>,
  );
  const user = userEvent.setup();
  await screen.findByText("Your books have no active checkpoint.");
  fireEvent.change(screen.getByLabelText("Reconciled through"), { target: { value: "2026-09-26" } });
  const mark = screen.getByRole("button", { name: "Mark checkpoint" });
  const acknowledgement = screen.getByRole("checkbox", { name: /I have reviewed the books/ });
  await user.click(acknowledgement);
  expect(mark).toBeEnabled();
  await user.click(screen.getByRole("checkbox", { name: "Check HDFC balance" }));
  expect(acknowledgement).not.toBeChecked();
  await user.click(acknowledgement);
  await user.click(screen.getByRole("button", { name: "Refresh checkpoints" }));
  expect(screen.getByRole("checkbox", { name: "Check HDFC balance" })).not.toBeChecked();
  expect(acknowledgement).not.toBeChecked();

  await user.click(screen.getByRole("checkbox", { name: "Check HDFC balance" }));
  await user.click(acknowledgement);
  await user.click(screen.getByRole("button", { name: "Post expense" }));
  const hdfc = screen.getByRole("checkbox", { name: "Check HDFC balance" });
  expect(hdfc.closest("li")).toHaveTextContent("₹19,979.99");
  expect(hdfc).not.toBeChecked();
  expect(acknowledgement).not.toBeChecked();
  expect(mark).toBeDisabled();
});

it.each([false, true])(
  "%s confirmation preserves the transaction draft or sends the exact retry token",
  async (confirmed) => {
    const original = fixture.transactions.find((t) => t.type === "expense")!;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const path = String(input);
      if (path === "/api/checkpoints") return json({ checkpoints: [checkpoint], revision: 9 });
      if (path === `/api/transactions/${original.id}`) {
        const headers = new Headers(init?.headers);
        if (headers.get("X-Checkpoint-Confirmation") === warning.token)
          return json({ ...original, description: "Changed draft" });
        return json({ error: "Checkpoint confirmation required.", checkpointWarning: warning }, 409);
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    const repository = createApiRepository(fetcher);
    repository.initialSnapshot = structuredClone(fixture);
    const close = vi.fn();
    render(
      <StoreProvider repository={repository}>
        <CheckpointProvider>
          <EditTransactionDialog id={original.id} onClose={close} toast={vi.fn()} />
        </CheckpointProvider>
      </StoreProvider>,
    );
    const user = userEvent.setup();
    const input = screen.getByRole("textbox", { name: "Merchant / description" });
    await user.clear(input);
    await user.type(input, "Changed draft");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = await screen.findByRole("dialog", { name: "Change reconciled books?" });
    expect(dialog).toHaveTextContent("20-09-2026");
    expect(within(dialog).getByRole("button", { name: "Cancel change" })).toHaveFocus();
    const mutations = () => fetcher.mock.calls.filter(([path]) => String(path).includes("/transactions/"));
    expect(mutations()).toHaveLength(1);
    await user.click(
      within(dialog).getByRole("button", {
        name: confirmed ? "Proceed and roll back checkpoint" : "Cancel change",
      }),
    );
    if (confirmed) {
      await waitFor(() => expect(close).toHaveBeenCalledOnce());
      expect(mutations()).toHaveLength(2);
      expect(new Headers(mutations()[1][1]?.headers).get("X-Checkpoint-Confirmation")).toBe(warning.token);
      expect(mutations()[1][1]?.body).toBe(mutations()[0][1]?.body);
    } else {
      expect(await screen.findByRole("alert")).toHaveTextContent("Change cancelled");
      expect(input).toHaveValue("Changed draft");
      expect(close).not.toHaveBeenCalled();
      expect(mutations()).toHaveLength(1);
    }
  },
);

it("fails closed if no checkpoint confirmation UI is mounted", async () => {
  expect(await confirmCheckpoint(warning)).toBe(false);
});

it("toggles rolled-back checkpoints inline while preserving valid history and row order", async () => {
  const repository = memoryRepository();
  repository.loadCheckpoints = async () => ({
    checkpoints: [
      { ...checkpoint, invalidatedAt: "2026-10-02T00:00:00Z", invalidatedFrom: "2026-09-26" },
      { ...checkpoint, id: crypto.randomUUID(), date: "2026-09-20" },
      { ...checkpoint, id: crypto.randomUUID(), date: "2026-09-10" },
    ],
    revision: 9,
  });
  render(
    <StoreProvider repository={repository}>
      <CheckpointProvider>
        <CheckpointsCard />
      </CheckpointProvider>
    </StoreProvider>,
  );
  const user = userEvent.setup();
  expect(await screen.findByText("Reconciled through 20-09-2026")).toBeInTheDocument();
  expect(screen.getByText("Current checkpoint")).toBeInTheDocument();
  expect(screen.getByText("Valid checkpoint")).toBeInTheDocument();
  expect(screen.queryByText("30-09-2026")).not.toBeInTheDocument();
  expect(screen.queryByText(/Invalidated by a change/)).not.toBeInTheDocument();

  const history = screen.getByRole("region", { name: "Checkpoint history" });
  const toggle = screen.getByRole("switch", { name: "Show rolled-back checkpoints" });
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(within(history).getAllByRole("listitem")).toHaveLength(2);
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(within(history).getByText("Invalidated by a change affecting 26-09-2026")).toBeInTheDocument();
  expect(within(history).getByText("Current checkpoint")).toBeInTheDocument();
  expect(within(history).getByText("Valid checkpoint")).toBeInTheDocument();
  const rows = within(history).getAllByRole("listitem");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent("30-09-2026");
  expect(rows[1]).toHaveTextContent("20-09-2026");
  expect(rows[2]).toHaveTextContent("10-09-2026");

  await user.keyboard(" ");
  expect(screen.queryByText("30-09-2026")).not.toBeInTheDocument();
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(toggle).toHaveFocus();
  expect(within(history).getAllByRole("listitem")).toHaveLength(2);
  expect(within(history).getByText("Current checkpoint")).toBeInTheDocument();

  await user.click(toggle);
  expect(within(history).getByText("30-09-2026")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(toggle);
  expect(within(history).queryByText("30-09-2026")).not.toBeInTheDocument();
});

it("shows an empty valid history when all checkpoints have been rolled back", async () => {
  const repository = memoryRepository();
  repository.loadCheckpoints = async () => ({
    checkpoints: [{ ...checkpoint, invalidatedAt: "2026-10-02T00:00:00Z", invalidatedFrom: "2026-09-26" }],
    revision: 9,
  });
  render(
    <StoreProvider repository={repository}>
      <CheckpointProvider>
        <CheckpointsCard />
      </CheckpointProvider>
    </StoreProvider>,
  );
  expect(await screen.findByText("No valid checkpoints.")).toBeInTheDocument();
  expect(screen.getByText("Your books have no active checkpoint.")).toBeInTheDocument();
  expect(screen.queryByText("30-09-2026")).not.toBeInTheDocument();
  const toggle = screen.getByRole("switch", { name: "Show rolled-back checkpoints" });
  await userEvent.click(toggle);
  expect(screen.getByRole("region", { name: "Checkpoint history" })).toHaveTextContent("30-09-2026");
  expect(screen.queryByText("No valid checkpoints.")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(toggle);
  expect(screen.getByText("No valid checkpoints.")).toBeInTheDocument();
  expect(screen.queryByText("30-09-2026")).not.toBeInTheDocument();
});
