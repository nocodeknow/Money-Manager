import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AddTransactionDialog } from "../features/transactions/add-transaction-dialog";
import { parsePaise, splitSchema } from "../features/transactions/split-schema";
import { fixture } from "./fixtures/ledger";
import { balancesAsOf, monthlyFlows, transactionAmounts } from "../lib/ledger";
import { makeTx } from "../state/store-model";
import { StoreProvider, useLedgerStore } from "../store";
import type { Transaction } from "../types";

const shared = () =>
  makeTx(
    {
      type: "split",
      date: "2026-10-03",
      description: "Shared payment",
      lines: [
        { ledgerId: "acc_kotak", debit: 0, credit: 1000 },
        { ledgerId: "exp_others", debit: 230, credit: 0 },
        { ledgerId: "per_friends", debit: 770, credit: 0 },
      ],
    },
    "test-split",
  );

describe("split accounting", () => {
  it("counts only the personal expense and updates the full account and person amounts", () => {
    const tx = shared();
    expect(transactionAmounts(tx)).toEqual({ total: 1000, income: 0, expense: 230 });
    expect(monthlyFlows([tx], ["2026-10"])[0]).toMatchObject({ income: 0, expense: 230, net: -230 });
    const state = structuredClone(fixture);
    const before = balancesAsOf(state.accounts, state.people, [], tx.date);
    const after = balancesAsOf(state.accounts, state.people, [tx], tx.date);
    expect(after.get("acc_kotak")! - before.get("acc_kotak")!).toBe(-1000);
    expect(after.get("per_friends")! - before.get("per_friends")!).toBe(770);
  });
  it("supports income plus funding, multiple sources, and simultaneous income and expenses", () => {
    const tx = makeTx(
      {
        type: "split",
        date: "2026-10-03",
        description: "Funding",
        lines: [
          { ledgerId: "acc_idfc", credit: 98.98, debit: 0 },
          { ledgerId: "inc_earnings", credit: 1.02, debit: 0 },
          { ledgerId: "acc_amazon", debit: 99, credit: 0 },
          { ledgerId: "exp_others", debit: 1, credit: 0 },
        ],
      },
      "funding",
    );
    expect(transactionAmounts(tx)).toEqual({ total: 100, income: 1.02, expense: 1 });
    expect(monthlyFlows([tx], ["2026-10"])[0].net).toBe(0.02);
  });
  it("rejects unbalanced or invalid entries even outside the form", () => {
    const lines = shared().lines;
    expect(() =>
      makeTx({ type: "split", date: "2026-10-03", description: "Bad", lines: lines.slice(0, 2) }, "bad"),
    ).toThrow();
    expect(() =>
      makeTx(
        {
          type: "split",
          date: "2026-10-03",
          description: "Bad",
          lines: [...lines, { ledgerId: "acc_cash", debit: NaN, credit: 1 }],
        },
        "bad",
      ),
    ).toThrow();
  });
});

it("validates paise, repeated ledgers, unknown selections, and unequal sides", () => {
  expect(parsePaise("98.98")).toBe(9898);
  expect(parsePaise("0.001")).toBeNull();
  expect(parsePaise("-10")).toBeNull();
  const schema = splitSchema(new Set(["acc_kotak", "per_friends"]), new Set(["exp_others", "per_friends"]));
  const data = {
    date: "2026-10-03",
    description: "Shared",
    note: "",
    from: [{ ledgerId: "acc_kotak", amount: "1000" }],
    to: [
      { ledgerId: "exp_others", amount: "230" },
      { ledgerId: "per_friends", amount: "770" },
    ],
  };
  expect(schema.safeParse(data).success).toBe(true);
  expect(
    schema.safeParse({
      ...data,
      from: [
        { ledgerId: "acc_kotak", amount: "500" },
        { ledgerId: "per_friends", amount: "500" },
      ],
      to: [
        { ledgerId: "exp_others", amount: "230" },
        { ledgerId: "per_friends", amount: "770" },
      ],
    }).success,
  ).toBe(true);
  const bidirectionalTx = makeTx(
    {
      type: "split",
      date: "2026-10-03",
      description: "Shared movie",
      lines: [
        { ledgerId: "acc_kotak", debit: 0, credit: 183.8 },
        { ledgerId: "per_friends", debit: 0, credit: 290 },
        { ledgerId: "exp_others", debit: 157.94, credit: 0 },
        { ledgerId: "per_friends", debit: 157.93, credit: 0 },
        { ledgerId: "acc_cash", debit: 157.93, credit: 0 },
      ],
    },
    "bidirectional-split",
  );
  expect(transactionAmounts(bidirectionalTx)).toEqual({ total: 473.8, income: 0, expense: 157.94 });
  const before = balancesAsOf(fixture.accounts, fixture.people, [], bidirectionalTx.date);
  const after = balancesAsOf(fixture.accounts, fixture.people, [bidirectionalTx], bidirectionalTx.date);
  expect(after.get("per_friends")! - before.get("per_friends")!).toBe(-132.07);
  expect(
    schema.safeParse({
      ...data,
      to: [
        { ledgerId: "exp_others", amount: "500" },
        { ledgerId: "exp_others", amount: "500" },
      ],
    }).success,
  ).toBe(false);
  expect(schema.safeParse({ ...data, from: [{ ledgerId: "missing", amount: "1000" }] }).success).toBe(false);
  expect(schema.safeParse({ ...data, date: "2026-02-30" }).success).toBe(false);
  expect(
    schema.safeParse({
      ...data,
      to: [
        { ledgerId: "exp_others", amount: "230" },
        { ledgerId: "per_friends", amount: "760" },
      ],
    }).success,
  ).toBe(false);
});

it("opens Split alongside the simple modes, fills a remainder, and saves one balanced entry", async () => {
  const user = userEvent.setup();
  const toast = vi.fn(),
    close = vi.fn();
  let last: Transaction | undefined;
  function Observer() {
    const { state } = useLedgerStore();
    last = state.transactions.find((t) => t.source === "manual" && t.description === "Shared test");
    return null;
  }
  render(
    <StoreProvider>
      <Observer />
      <AddTransactionDialog onClose={close} toast={toast} />
    </StoreProvider>,
  );
  await user.click(screen.getByRole("radio", { name: "Split" }));
  await user.type(screen.getByLabelText("Description"), "Shared test");
  await user.click(screen.getByRole("button", { name: "To 1" }));
  await user.click(screen.getByRole("option", { name: "Daily expenses › Others" }));
  await user.click(screen.getByRole("button", { name: "Add allocation" }));
  await user.click(screen.getByRole("button", { name: "To 2" }));
  await user.click(screen.getByRole("option", { name: "Friends" }));
  await user.type(screen.getByLabelText("From 1 amount (INR)"), "1000");
  await user.type(screen.getByLabelText("To 1 amount (INR)"), "230");
  await user.click(screen.getByRole("button", { name: "Add split" }));
  expect(await screen.findByText("Enter a positive amount with at most two decimals.")).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  const allocationAmount = screen.getByLabelText("To 2 amount (INR)");
  await user.type(allocationAmount, "770");
  await waitFor(() =>
    expect(screen.queryByText("Enter a positive amount with at most two decimals.")).not.toBeInTheDocument(),
  );
  expect(allocationAmount).not.toHaveAttribute("aria-invalid");
  await user.clear(allocationAmount);
  expect(await screen.findByText("Enter a positive amount with at most two decimals.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Use remaining ₹770.00" }));
  expect(screen.getByLabelText("To 2 amount (INR)")).toHaveValue("770.00");
  await user.click(screen.getByRole("button", { name: "Add split" }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(toast).toHaveBeenCalledTimes(1);
  expect(last?.type).toBe("split");
  expect(last?.lines).toHaveLength(3);
  expect(transactionAmounts(last!)).toEqual({ total: 1000, expense: 230, income: 0 });
});

it("keeps the same dialog and type controls mounted and preserves drafts when switching Split and Transfer", async () => {
  const user = userEvent.setup();
  render(
    <StoreProvider>
      <AddTransactionDialog initialType="transfer" onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  const dialog = screen.getByRole("dialog");
  const splitRadio = screen.getByRole("radio", { name: "Split" });
  const transferRadio = screen.getByRole("radio", { name: "Transfer" });
  const amount = screen.getByRole("textbox", { name: "Amount (INR)" });
  expect(screen.getByRole("button", { name: "To" })).toHaveFocus();
  await user.type(amount, "123.45");
  await user.type(screen.getByRole("textbox", { name: "Description (optional)" }), "Transfer draft");
  await user.click(splitRadio);
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(screen.getByRole("radio", { name: "Split" })).toBe(splitRadio);
  await waitFor(() => expect(screen.getByRole("textbox", { name: "From 1 amount (INR)" })).toHaveFocus());
  await user.type(screen.getByRole("textbox", { name: "Description" }), "Split draft");
  await user.type(screen.getByRole("textbox", { name: "From 1 amount (INR)" }), "500");
  await user.click(screen.getByRole("button", { name: "Add allocation" }));
  await user.click(transferRadio);
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(screen.getByRole("textbox", { name: "Amount (INR)" })).toHaveValue("123.45");
  expect(screen.getByRole("textbox", { name: "Description (optional)" })).toHaveValue("Transfer draft");
  await waitFor(() => expect(screen.getByRole("button", { name: "To" })).toHaveFocus());
  await user.click(splitRadio);
  expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue("Split draft");
  expect(screen.getByRole("textbox", { name: "From 1 amount (INR)" })).toHaveValue("500");
  expect(screen.getByRole("textbox", { name: "To 2 amount (INR)" })).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBe(dialog);
});

it("focuses the visible Split form when opened directly", () => {
  render(
    <StoreProvider>
      <AddTransactionDialog initialType="split" onClose={vi.fn()} toast={vi.fn()} />
    </StoreProvider>,
  );
  expect(screen.getByRole("textbox", { name: "From 1 amount (INR)" })).toHaveFocus();
});
