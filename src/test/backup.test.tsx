import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { createBackup, MAX_BACKUP_BYTES } from "../../shared/backup";
import { BackupCard } from "../features/settings/backup-card";
import { createApiRepository } from "../data/repository";
import { StoreProvider, useLedgerStore } from "../store";
import { fixture } from "./fixtures/ledger";
import { memoryRepository } from "./fixtures/repository";

function Snapshot() {
  return <div aria-label="Saved ledger">{JSON.stringify(useLedgerStore().state)}</div>;
}
const saved = () => JSON.parse(screen.getByLabelText("Saved ledger").textContent!) as typeof fixture;
function file(input: unknown, name = "backup.json") {
  const text = typeof input === "string" ? input : JSON.stringify(input);
  const selected = new File([text], name, { type: "application/json" });
  // jsdom's File does not yet implement Blob.text; browsers do.
  Object.defineProperty(selected, "text", { value: async () => text });
  return selected;
}
const checkboxName = /I have a backup of my current ledger/;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("downloads the latest database backup instead of the stale browser snapshot", async () => {
  const repository = memoryRepository();
  const latest = structuredClone(fixture);
  latest.transactions = [];
  repository.exportBackup = vi.fn().mockResolvedValue(createBackup(latest));
  const createUrl = vi.fn().mockReturnValue("blob:backup"),
    revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = revoke;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <BackupCard />
    </StoreProvider>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Download backup" }));
  expect(await screen.findByRole("status")).toHaveTextContent("0 saved transactions");
  expect(repository.exportBackup).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledOnce();
  expect(createUrl).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledWith("blob:backup");
  expect(saved()).toEqual(fixture);
});
it("rejects broken, unsupported and oversized files without calling restore or changing the ledger", async () => {
  const repository = memoryRepository();
  repository.previewRestore = vi.fn(repository.previewRestore);
  repository.restoreBackup = vi.fn(repository.restoreBackup);
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <BackupCard />
    </StoreProvider>,
  );
  const user = userEvent.setup();
  await user.upload(screen.getByLabelText("Backup file"), file("{not json"));
  expect(await screen.findByRole("alert")).toHaveTextContent("valid JSON");
  await user.upload(screen.getByLabelText("Backup file"), file({ ...createBackup(fixture), version: 99 }));
  expect(await screen.findByRole("alert")).toHaveTextContent("valid supported Money Manager backup");
  const large = file("{}");
  Object.defineProperty(large, "size", { value: MAX_BACKUP_BYTES + 1 });
  await user.upload(screen.getByLabelText("Backup file"), large);
  expect(await screen.findByRole("alert")).toHaveTextContent("no larger than 8 MiB");
  expect(repository.previewRestore).not.toHaveBeenCalled();
  expect(repository.restoreBackup).not.toHaveBeenCalled();
  expect(saved()).toEqual(fixture);
});
it("requires review, a current backup acknowledgement and typed confirmation before restoring", async () => {
  const repository = memoryRepository();
  repository.restoreBackup = vi.fn(repository.restoreBackup);
  const target = structuredClone(fixture);
  target.accounts[0].name = "Restored savings";
  target.transactions = [];
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <BackupCard />
    </StoreProvider>,
  );
  await user.upload(screen.getByLabelText("Backup file"), file(createBackup(target)));
  const dialog = await screen.findByRole("dialog", { name: "Review ledger restore" });
  expect(within(dialog).getByRole("table")).toBeInTheDocument();
  expect(within(dialog).getByText(/contains no transactions/)).toBeInTheDocument();
  const button = screen.getByRole("button", { name: "Replace ledger" });
  expect(button).toBeDisabled();
  await user.type(screen.getByLabelText("Type REPLACE to confirm"), "REPLACE");
  expect(button).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: checkboxName }));
  expect(button).toBeEnabled();
  expect(saved()).toEqual(fixture);
  await user.click(button);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(saved()).toEqual(target);
  expect(await repository.loadSnapshot()).toEqual(target);
});
it("keeps the review open on a failed restore and retries with the same operation ID", async () => {
  const repository = memoryRepository();
  const restore = repository.restoreBackup;
  let confirm!: (value: typeof fixture) => void;
  repository.restoreBackup = vi
    .fn()
    .mockRejectedValueOnce(new Error("Response interrupted"))
    .mockImplementationOnce(
      () =>
        new Promise<typeof fixture>((resolve) => {
          confirm = resolve;
        }),
    );
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <BackupCard />
    </StoreProvider>,
  );
  const backup = createBackup({ ...fixture, transactions: [] });
  await user.upload(screen.getByLabelText("Backup file"), file(backup));
  await screen.findByRole("dialog");
  await user.click(screen.getByRole("checkbox", { name: checkboxName }));
  await user.type(screen.getByLabelText("Type REPLACE to confirm"), "REPLACE");
  await user.click(screen.getByRole("button", { name: "Replace ledger" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Response interrupted");
  expect(saved()).toEqual(fixture);
  await user.click(screen.getByRole("button", { name: "Replace ledger" }));
  await waitFor(() => expect(repository.restoreBackup).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(saved()).toEqual(fixture);
  const calls = vi.mocked(repository.restoreBackup).mock.calls;
  expect(calls[0][0].requestId).toBe(calls[1][0].requestId);
  await act(async () => {
    await restore(calls[1][0]);
    confirm(backup.data);
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(saved()).toEqual(backup.data);
});
it("refreshes a stale review and requires confirmation again with a new operation ID", async () => {
  const repository = memoryRepository();
  const preview = repository.previewRestore;
  repository.previewRestore = vi
    .fn()
    .mockImplementationOnce(preview)
    .mockImplementationOnce(async (backup) => ({ ...(await preview(backup)), revision: 42 }));
  repository.restoreBackup = vi
    .fn()
    .mockRejectedValueOnce(new Error("Ledger changed after review"))
    .mockImplementationOnce(async (input) => input.backup.data);
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <BackupCard />
    </StoreProvider>,
  );
  await user.upload(screen.getByLabelText("Backup file"), file(createBackup(fixture)));
  await screen.findByRole("dialog");
  await user.click(screen.getByRole("checkbox", { name: checkboxName }));
  await user.type(screen.getByLabelText("Type REPLACE to confirm"), "REPLACE");
  await user.click(screen.getByRole("button", { name: "Replace ledger" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("changed after review");
  await user.click(screen.getByRole("button", { name: "Review again" }));
  await waitFor(() => expect(screen.getByLabelText("Type REPLACE to confirm")).toHaveValue(""));
  expect(screen.getByRole("checkbox", { name: checkboxName })).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Replace ledger" })).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: checkboxName }));
  await user.type(screen.getByLabelText("Type REPLACE to confirm"), "REPLACE");
  await user.click(screen.getByRole("button", { name: "Replace ledger" }));
  const calls = vi.mocked(repository.restoreBackup).mock.calls;
  expect(calls[1][0].expectedRevision).toBe(42);
  expect(calls[0][0].requestId).not.toBe(calls[1][0].requestId);
});
it("checks backup API responses and sends the explicit restore confirmation", async () => {
  const backup = createBackup(fixture);
  const preview = {
    revision: 9,
    current: { accounts: 4, people: 2, categories: 3, transactions: 4, allocations: 9, archived: 0 },
    incoming: { accounts: 4, people: 2, categories: 3, transactions: 4, allocations: 9, archived: 0 },
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(backup))
    .mockResolvedValueOnce(Response.json(preview))
    .mockResolvedValueOnce(Response.json(fixture))
    .mockResolvedValueOnce(Response.json({ error: "Stale review" }, { status: 409 }));
  const repository = createApiRepository(fetcher);
  expect(await repository.exportBackup()).toEqual(backup);
  expect(await repository.previewRestore(backup)).toEqual(preview);
  const input = { backup, requestId: crypto.randomUUID(), expectedRevision: 9, confirm: "REPLACE" as const };
  expect(await repository.restoreBackup(input)).toEqual(fixture);
  expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
    "/api/backup",
    "/api/backup/preview",
    "/api/backup/restore",
  ]);
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual(input);
  await expect(repository.restoreBackup(input)).rejects.toThrow("Stale review");
});

it("shows backup download and review failures without changing saved state", async () => {
  const repository = memoryRepository();
  repository.exportBackup = vi.fn().mockRejectedValue(new Error("Backup connection unavailable"));
  repository.previewRestore = vi.fn().mockRejectedValue(new Error("Could not review this backup"));
  repository.restoreBackup = vi.fn(repository.restoreBackup);
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <Snapshot />
      <BackupCard />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Download backup" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Backup connection unavailable");
  await user.upload(screen.getByLabelText("Backup file"), file(createBackup(fixture)));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not review this backup");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(repository.restoreBackup).not.toHaveBeenCalled();
  expect(saved()).toEqual(fixture);
});
