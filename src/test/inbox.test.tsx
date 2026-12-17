import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { addDays, fmtDate } from "../lib/format";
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
  "reviews %s with editable prefills, a blank description with the narration as placeholder, and only the relevant types",
  async (direction) => {
    const { approve, close, user } = setup(direction);
    expect(screen.queryByRole("radio", { name: direction === "debit" ? "Income" : "Expense" })).toBeNull();
    const description = screen.getByRole("textbox", {
      name: /Merchant \/ description|Received from \/ description/,
    });
    expect(description).toHaveValue("");
    expect(description).toHaveAttribute("placeholder", "Imported reference");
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
it("an incoming transfer prefills destination and leaves the description blank", async () => {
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
  await user.clear(
    screen.getByRole("textbox", { name: /Merchant \/ description|Received from \/ description/ }),
  );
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
it("offers review and refresh without manual import controls", async () => {
  renderInbox();
  await screen.findByRole("table");
  expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Choose Inbox JSON file")).toBeNull();
  expect(screen.queryByRole("button", { name: /Choose JSON|Sync from Sheets/ })).toBeNull();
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
  // Description is optional and starts blank; the narration is only a placeholder hint.
  expect(screen.getByRole("textbox", { name: "Merchant / description" })).toHaveValue("");
  await user.keyboard("{Control>}{Enter}{/Control}");
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(approve).toHaveBeenCalledOnce();
});

it("focuses the blank source for incoming transfers and the first blank split allocation", async () => {
  const { user } = setup("credit");
  await user.click(screen.getByRole("radio", { name: "Transfer" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "From" })).toHaveFocus());
  await user.keyboard("Kotak{Enter}");
  expect(screen.getByRole("textbox", { name: "Description (optional)" })).toHaveValue("");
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

it("confirms the loaded IDs and count, leaving new arrivals for the next refresh", async () => {
  const { repository, user } = renderInbox();
  const clear = vi.spyOn(repository, "clearInbox");
  const later = { ...item, id: "10000000-0000-4000-8000-000000000002", narrationHint: "Later arrival" };
  await screen.findByRole("table");
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.getByRole("dialog", { name: "Clear 1 Inbox entry?" })).toHaveTextContent(
    "Entries arriving after this list was loaded will stay",
  );
  vi.spyOn(repository, "loadInbox").mockResolvedValue([later]);
  await user.click(screen.getByRole("button", { name: "Clear Inbox" }));
  expect(clear).toHaveBeenCalledWith([item.id]);
  expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
  expect(screen.queryByText("Later arrival")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByText("Later arrival")).toBeInTheDocument();
});

it("shows possible matches without hiding a legitimate same-amount Inbox entry", async () => {
  const transaction = (await memoryRepository().loadSnapshot()).transactions.find(
    (tx) => tx.type === "expense",
  )!;
  const pending = {
    ...item,
    date: transaction.date,
    amount: transaction.amount,
    accountId: transaction.accountId,
    bankReference: "BANK-REVIEW",
  };
  const { user } = renderInbox(memoryRepository([pending]));
  expect(
    await screen.findByText(/Exact match · 1 ledger entry with the same date, account and amount/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Possible duplicate/)).not.toBeInTheDocument();
  expect(screen.queryByText("Bank reference: BANK-REVIEW")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Expense Imported reference" }));
  expect(await screen.findByText("Check possible duplicates before approving")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Approve transaction" })).toBeEnabled();
});

it("words same-amount movements a day or two apart as possible duplicates, not exact matches", async () => {
  const transaction = (await memoryRepository().loadSnapshot()).transactions.find(
    (tx) => tx.type === "expense",
  )!;
  const pending = {
    ...item,
    date: addDays(transaction.date, 2),
    amount: transaction.amount,
    accountId: transaction.accountId,
  };
  const later = {
    ...pending,
    id: "10000000-0000-4000-8000-000000000003",
    date: addDays(transaction.date, 5),
  };
  renderInbox(memoryRepository([pending, later]));
  expect(
    await screen.findByText(
      /Possible duplicate · 1 ledger entry with the same account and amount within 2 days/,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Exact match/)).not.toBeInTheDocument();
});

it("shows pending raw alerts in a minimal modal near Refresh", async () => {
  const { repository, user } = renderInbox();
  vi.spyOn(repository, "loadPendingRawEvents").mockResolvedValue({
    events: [
      {
        id: "raw-1",
        source: "sms",
        externalId: "ext-1",
        receivedAt: "2026-12-07T12:00:00.000Z",
        occurredAt: "2026-12-07T11:59:00.000Z",
        sender: "HDFCBK",
        subject: null,
        bodyText: "Rs.250 spent on HDFC Card at Tea Shop",
        metadata: null,
        status: "pending",
        processedAt: null,
        inboxIds: null,
      },
    ],
    nextCursor: null,
  });
  await screen.findByRole("table");
  await user.click(screen.getByRole("button", { name: "Pending classification" }));
  const dialog = await screen.findByRole("dialog", { name: "Pending classification" });
  expect(dialog).toHaveTextContent("sms");
  expect(dialog).toHaveTextContent("HDFCBK");
  expect(dialog).toHaveTextContent("Rs.250 spent on HDFC Card at Tea Shop");
});

it("pages through more than one page of pending raw alerts", async () => {
  const { repository, user } = renderInbox();
  const event = (id: string, bodyText: string) => ({
    id,
    source: "sms",
    externalId: `ext-${id}`,
    receivedAt: "2026-12-07T12:00:00.000Z",
    occurredAt: null,
    sender: "HDFCBK",
    subject: null,
    bodyText,
    metadata: null,
    status: "pending" as const,
    processedAt: null,
    inboxIds: null,
  });
  const load = vi
    .spyOn(repository, "loadPendingRawEvents")
    .mockResolvedValueOnce({ events: [event("raw-1", "First page alert")], nextCursor: "cursor-1" })
    .mockResolvedValueOnce({ events: [event("raw-2", "Second page alert")], nextCursor: null });
  await screen.findByRole("table");
  await user.click(screen.getByRole("button", { name: "Pending classification" }));
  const dialog = await screen.findByRole("dialog", { name: "Pending classification" });
  expect(await within(dialog).findByText("First page alert")).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Load more" }));
  expect(await within(dialog).findByText("Second page alert")).toBeInTheDocument();
  expect(within(dialog).getByText("First page alert")).toBeInTheDocument();
  expect(load).toHaveBeenLastCalledWith("cursor-1");
  expect(within(dialog).queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
});
