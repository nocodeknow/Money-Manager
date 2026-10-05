import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { StoreProvider } from "../store";
import { DialogProvider } from "../providers/dialogs";
import { NotificationProvider } from "../providers/notifications";
import { memoryRepository } from "./fixtures/repository";

it("cancels the opening N key before form focus and leaves typing in inputs alone", async () => {
  render(
    <StoreProvider repository={memoryRepository()}>
      <NotificationProvider>
        <DialogProvider>
          <input aria-label="Search" />
        </DialogProvider>
      </NotificationProvider>
    </StoreProvider>,
  );
  const user = userEvent.setup();
  expect(fireEvent.keyDown(document.body, { key: "n", cancelable: true })).toBe(false);
  const amount = await screen.findByRole("textbox", { name: "Amount (INR)" });
  expect(amount).toHaveValue("");
  const description = screen.getByRole("textbox", { name: "Merchant / description" });
  await user.type(description, "normal narration");
  expect(description).toHaveValue("normal narration");
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
});

it("offers People for a new expense and saves it with no description", async () => {
  const repository = memoryRepository();
  const user = userEvent.setup();
  render(
    <StoreProvider repository={repository}>
      <NotificationProvider>
        <DialogProvider>
          <span>Ready</span>
        </DialogProvider>
      </NotificationProvider>
    </StoreProvider>,
  );
  fireEvent.keyDown(document.body, { key: "n", cancelable: true });
  await screen.findByRole("textbox", { name: "Amount (INR)" });
  await user.click(screen.getByRole("button", { name: "Paid from" }));
  await user.click(screen.getByRole("option", { name: "Friends" }));
  await user.click(screen.getByRole("button", { name: "Category" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses › Others" }));
  await user.type(screen.getByRole("textbox", { name: "Amount (INR)" }), "100");
  await user.click(screen.getByRole("button", { name: "Add expense" }));
  await screen.findByText(/Expense added/);
  expect(
    (await repository.loadSnapshot()).transactions.find(
      (tx) => tx.accountId === "per_friends" && tx.type === "expense",
    ),
  ).toMatchObject({
    accountId: "per_friends",
    description: "",
  });
});
