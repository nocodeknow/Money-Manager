import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { CheckpointProvider, CheckpointsCard } from "../features/checkpoints/checkpoints";
import { StoreProvider } from "../store";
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
  fireEvent.change(screen.getByLabelText("Reconciled through"), { target: { value: "2026-09-30" } });
  await user.click(screen.getByRole("checkbox"));
  await waitFor(() => expect(mark).toBeEnabled());
  await user.click(mark);
  expect(repository.createCheckpoint).toHaveBeenCalledWith(
    expect.objectContaining({ date: "2026-09-30", expectedRevision: 7 }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent(
    `Books reconciled through ${fmtDate("2026-09-30")}`,
  );
  expect(screen.getByText("Current checkpoint")).toBeInTheDocument();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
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

it("shows invalidated history separately from the active checkpoint", async () => {
  const repository = memoryRepository();
  repository.loadCheckpoints = async () => ({
    checkpoints: [
      { ...checkpoint, invalidatedAt: "2026-10-02T00:00:00Z", invalidatedFrom: "2026-09-26" },
      { ...checkpoint, id: crypto.randomUUID(), date: "2026-09-20" },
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
  expect(await screen.findByText("Reconciled through 20-09-2026")).toBeInTheDocument();
  expect(screen.getByText("Invalidated by a change affecting 26-09-2026")).toBeInTheDocument();
});
