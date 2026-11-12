import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { fmtDate } from "../lib/format";
import type { InboxItem } from "../../shared/inbox";
import { StoreProvider } from "../store";
import { DialogProvider } from "../providers/dialogs";
import { NotificationProvider } from "../providers/notifications";
import InboxPage from "../pages/Inbox";
import { AddTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { memoryRepository } from "./fixtures/repository";

const item: InboxItem = {
  id: "10000000-0000-4000-8000-000000000001",
  date: "2026-10-03",
  amount: 1250.5,
  accountId: "acc_hdfc",
  direction: "debit",
  narrationHint: "Imported reference",
  receivedAt: "2026-10-04T00:00:00.000Z",
};
function setup(direction: InboxItem["direction"] = "debit") {
  const pending = { ...item, direction };
  const repository = memoryRepository([pending]);
  const approve = vi.spyOn(repository, "approveInbox");
  const close = vi.fn();
  const onApproved = vi.fn();
  render(
    <StoreProvider repository={repository}>
      <AddTransactionDialog
        review={{ item: pending, onApproved }}
        initialType={direction === "debit" ? "expense" : "income"}
        onClose={close}
        toast={vi.fn()}
      />
    </StoreProvider>,
  );
  return { repository, approve, close, onApproved, user: userEvent.setup() };
}
it.each(["debit", "credit"] as const)(
  "reviews %s with editable prefills, optional narration and only the relevant types",
  async (direction) => {
    const { approve, close, user } = setup(direction);
    expect(screen.queryByRole("radio", { name: direction === "debit" ? "Income" : "Expense" })).toBeNull();
    const description = screen.getByRole("textbox", {
      name: /Merchant \/ description|Received from \/ description/,
    });
    expect(description).toHaveValue("");
    const amount = screen.getByRole("textbox", { name: "Amount (INR)" });
    expect(amount).toHaveValue("1250.5");
    expect(amount).not.toBeDisabled();
    expect(screen.getAllByLabelText("Date")[0]).toHaveValue(fmtDate(item.date));
    await user.click(screen.getByRole("button", { name: "Approve transaction" }));
    expect(screen.queryByText("Enter your own description before approving.")).toBeNull();
    expect(approve).not.toHaveBeenCalled();
    await user.clear(amount);
    await user.type(amount, "400");
    await user.click(screen.getByRole("button", { name: "Category" }));
    await user.click(
      screen.getByRole("option", { name: direction === "debit" ? "Daily expenses › Others" : "Earnings" }),
    );
    await user.click(screen.getByRole("button", { name: "Approve transaction" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(approve).toHaveBeenCalledWith(
      item.id,
      expect.objectContaining({ description: "", amount: 400, source: "import" }),
    );
  },
);
it("an incoming transfer prefills destination and allows no description", async () => {
  const { approve, user } = setup("credit");
  await user.click(screen.getByRole("radio", { name: "Transfer" }));
  expect(screen.getByRole("button", { name: "To" })).toHaveTextContent("HDFC");
  expect(screen.getByRole("button", { name: "From" })).toHaveTextContent("Select an account");
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  expect(screen.queryByText("Enter your own description before approving.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "From" }));
  await user.click(screen.getByRole("option", { name: "Kotak" }));
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  await waitFor(() =>
    expect(approve).toHaveBeenCalledWith(
      item.id,
      expect.objectContaining({
        type: "transfer",
        accountId: "acc_kotak",
        toAccountId: "acc_hdfc",
        description: "",
      }),
    ),
  );
});
it.each(["debit", "credit"] as const)(
  "split review prefills the correct %s allocation and keeps it editable",
  async (direction) => {
    const { user, approve } = setup(direction);
    await user.click(screen.getByRole("radio", { name: "Split" }));
    const side = direction === "debit" ? "From" : "To";
    expect(screen.getByRole("textbox", { name: `${side} 1 amount (INR)` })).toHaveValue("1250.5");
    expect(screen.getByRole("textbox", { name: `${side} 1 amount (INR)` })).not.toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Approve transaction" }));
    expect(screen.queryByText("Enter a description.")).toBeNull();
    expect(approve).not.toHaveBeenCalled();
  },
);
it("failed approval keeps the review open and retains the typed narration", async () => {
  const { repository, user, close } = setup();
  vi.spyOn(repository, "approveInbox").mockRejectedValue(new Error("Could not save approval"));
  await user.type(
    screen.getByRole("textbox", { name: /Merchant \/ description|Received from \/ description/ }),
    "My narration",
  );
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses › Others" }));
  await user.click(screen.getByRole("button", { name: "Approve transaction" }));
  expect(await screen.findByText("Could not save approval")).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(
    screen.getByRole("textbox", { name: /Merchant \/ description|Received from \/ description/ }),
  ).toHaveValue("My narration");
  expect(await repository.loadInbox()).toHaveLength(1);
});
it("Inbox searches pending entries, opens shared review, and discards only after confirmation", async () => {
  const repository = memoryRepository([item]);
  const discard = vi.spyOn(repository, "discardInbox");
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <NotificationProvider>
        <DialogProvider>
          <InboxPage />
        </DialogProvider>
      </NotificationProvider>
    </StoreProvider>,
  );
  expect(await screen.findByRole("table")).toHaveTextContent("03-10-2026");
  fireEvent.change(screen.getByRole("textbox", { name: "Search Inbox" }), { target: { value: "missing" } });
  expect(screen.getByText("No matching entries")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Search Inbox" }), { target: { value: "" } });
  await user.click(screen.getByRole("button", { name: "Expense Imported reference" }));
  expect(await screen.findByRole("dialog", { name: "Review transaction" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Discard Imported reference" }));
  expect(discard).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Discard entry" }));
  expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
  expect(discard).toHaveBeenCalledOnce();
});
function renderInbox(repository = memoryRepository([item])) {
  render(
    <StoreProvider repository={repository}>
      <NotificationProvider>
        <DialogProvider>
          <InboxPage />
        </DialogProvider>
      </NotificationProvider>
    </StoreProvider>,
  );
  return { repository, user: userEvent.setup() };
}
it("uploads a cloud Inbox file and rejects malformed or oversized files before sending", async () => {
  const repository = memoryRepository();
  vi.spyOn(repository, "loadImportSettings").mockResolvedValue({
    enabledMethods: ["local-json"],
    localPath: "",
    localJsonUpload: true,
    sheetsConfigured: false,
  });
  const sync = vi.spyOn(repository, "syncInbox");
  renderInbox(repository);
  await screen.findByRole("button", { name: "Choose JSON file" });
  const input = screen.getByLabelText("Choose Inbox JSON file");
  const payload = {
    version: 1,
    entries: [
      {
        id: "row-1",
        date: "2026-10-03",
        amount: 10,
        account: "HDFC",
        direction: "debit",
        narration: "Uploaded entry",
      },
    ],
  };
  const file = new File([JSON.stringify(payload)], "inbox.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => JSON.stringify(payload) });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(sync).toHaveBeenCalledWith(payload));
  await waitFor(() => expect(screen.getByRole("button", { name: "Choose JSON file" })).not.toBeDisabled());
  const malformed = new File(["{"], "bad.json", { type: "application/json" });
  Object.defineProperty(malformed, "text", { value: async () => "{" });
  fireEvent.change(input, { target: { files: [malformed] } });
  await screen.findByText("Choose a valid JSON file. Nothing was imported.");
  fireEvent.change(input, { target: { files: [new File(["x".repeat(65537)], "large.json")] } });
  await screen.findByText("JSON exceeds the 64 KiB import limit.");
  expect(sync).toHaveBeenCalledTimes(1);
});
it("clears all entries after confirmation, including filtered entries, and allows reset when empty", async () => {
  const { repository, user } = renderInbox();
  const clear = vi.spyOn(repository, "clearInbox");
  const before = await repository.loadSnapshot();
  await screen.findByRole("table");
  fireEvent.change(screen.getByRole("textbox", { name: "Search Inbox" }), { target: { value: "missing" } });
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  expect(clear).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toHaveTextContent("Approved transactions stay in your ledger");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await repository.loadInbox()).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  await user.click(screen.getByRole("button", { name: "Clear Inbox" }));
  await screen.findByText("Nothing to review");
  expect(clear).toHaveBeenCalledOnce();
  expect(await repository.loadSnapshot()).toEqual(before);
  expect(screen.getByRole("textbox", { name: "Search Inbox" })).toHaveValue("");
  expect(screen.getByRole("button", { name: "Clear all" })).not.toBeDisabled();
  expect(screen.getByRole("button", { name: "Import local JSON" })).not.toBeDisabled();
});
it("keeps entries and confirmation available when clearing fails", async () => {
  const { repository, user } = renderInbox();
  vi.spyOn(repository, "clearInbox").mockRejectedValueOnce(new Error("Could not clear Inbox"));
  await screen.findByRole("table");
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  await user.click(screen.getByRole("button", { name: "Clear Inbox" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not clear Inbox");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(await repository.loadInbox()).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Clear Inbox" }));
  expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
});

it.each([
  ["debit", "Expense"],
  ["debit", "Transfer"],
  ["debit", "Split"],
  ["credit", "Income"],
  ["credit", "Transfer"],
  ["credit", "Split"],
] as const)("opens %s entries directly as %s without posting", async (direction, type) => {
  const { repository, user } = renderInbox(memoryRepository([{ ...item, direction }]));
  const approve = vi.spyOn(repository, "approveInbox");
  const table = await screen.findByRole("table");
  expect(screen.queryByRole("columnheader", { name: "Direction" })).toBeNull();
  expect(table).toHaveTextContent(direction === "credit" ? "Inflow +₹1,250.50" : "Outflow −₹1,250.50");
  expect(
    screen.queryByRole("button", {
      name: `${direction === "credit" ? "Expense" : "Income"} Imported reference`,
    }),
  ).toBeNull();
  await user.click(screen.getByRole("button", { name: `${type} Imported reference` }));
  expect(await screen.findByRole("radio", { name: type })).toBeChecked();
  if (type === "Transfer") {
    expect(screen.getByRole("button", { name: direction === "credit" ? "To" : "From" })).toHaveTextContent(
      "HDFC",
    );
    expect(screen.getByRole("button", { name: direction === "credit" ? "From" : "To" })).toHaveTextContent(
      /Select/,
    );
  } else if (type === "Split") {
    expect(
      screen.getByRole("textbox", { name: `${direction === "credit" ? "To" : "From"} 1 amount (INR)` }),
    ).toHaveValue("1250.5");
  }
  expect(approve).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await repository.loadInbox()).toHaveLength(1);
});

it("focuses the first blank review field, advances after Enter, and approves with Ctrl+Enter", async () => {
  const { user, approve, close } = setup();
  await waitFor(() => expect(screen.getByRole("button", { name: "Category" })).toHaveFocus());
  await user.keyboard("Others{Enter}");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Merchant / description" })).toHaveFocus());
  await user.keyboard("{Control>}{Enter}{/Control}");
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(approve).toHaveBeenCalledOnce();
});

it("focuses the blank source for incoming transfers and the first blank split allocation", async () => {
  const { user } = setup("credit");
  await user.click(screen.getByRole("radio", { name: "Transfer" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "From" })).toHaveFocus());
  await user.keyboard("Kotak{Enter}");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Description (optional)" })).toHaveFocus());
  await user.click(screen.getByRole("radio", { name: "Split" }));
  expect(screen.getByRole("button", { name: "From 1" })).toHaveTextContent("Kotak");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "From 1 amount (INR)" })).toHaveFocus());
});

it("Ctrl+Enter from dropdown search validates the form without selecting or posting", async () => {
  const { user, approve } = setup();
  await waitFor(() => expect(screen.getByRole("button", { name: "Category" })).toHaveFocus());
  await user.keyboard("Others");
  expect(screen.getByRole("combobox")).toHaveFocus();
  await user.keyboard("{Control>}{Enter}{/Control}");
  await waitFor(() => expect(screen.getByText("Choose a category.")).toBeInTheDocument());
  expect(approve).not.toHaveBeenCalled();
});
