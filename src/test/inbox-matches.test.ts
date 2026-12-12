import { describe, expect, it } from "vitest";
import { addDays } from "../lib/format";
import { findInboxMatches } from "../../shared/inbox-matches";
import { fixture } from "./fixtures/ledger";
import type { InboxItem } from "../../shared/inbox";
const item: InboxItem = {
  id: crypto.randomUUID(),
  date: "2026-09-28",
  amount: 500,
  accountId: "acc_kotak",
  direction: "debit",
  narrationHint: "",
  receivedAt: "2026-10-01T00:00:00.000Z",
};
it("matches actual account movements and direction rather than a transfer's gross total", () => {
  const transfer = fixture.transactions.find((tx) => tx.type === "transfer")!;
  const from = transfer.lines.find((line) => line.credit > 0)!;
  const to = transfer.lines.find((line) => line.debit > 0)!;
  const alert = { ...item, date: transfer.date, accountId: from.ledgerId, amount: from.credit };
  expect(findInboxMatches(alert, [transfer], []).transactions).toHaveLength(1);
  expect(findInboxMatches({ ...alert, direction: "credit" }, [transfer], []).transactions).toHaveLength(0);
  expect(
    findInboxMatches(
      { ...alert, accountId: to.ledgerId, direction: "credit", amount: to.debit },
      [transfer],
      [],
    ).transactions,
  ).toHaveLength(1);
});
it("keeps distinct same-amount alerts visible as candidates instead of suppressing them", () => {
  const other = { ...item, id: crypto.randomUUID() };
  expect(findInboxMatches(item, [], [item, other]).inbox).toEqual([other]);
  expect(findInboxMatches(item, [], [{ ...other, date: "2026-09-29" }]).inbox).toHaveLength(0);
});

describe("possible duplicates within ±2 days", () => {
  const expense = fixture.transactions.find((tx) => tx.type === "expense")!;
  const from = expense.lines.find((line) => line.credit > 0)!;
  const alert = { ...item, date: expense.date, accountId: from.ledgerId, amount: from.credit };

  it("keeps exact-date matches separate from nearby-date candidates", () => {
    const exact = findInboxMatches(alert, [expense], []);
    expect(exact.transactions).toEqual([expense]);
    expect(exact.nearTransactions).toEqual([]);
    for (const offset of [-2, -1, 1, 2]) {
      const nearby = findInboxMatches({ ...alert, date: addDays(expense.date, offset) }, [expense], []);
      expect(nearby.transactions).toEqual([]);
      expect(nearby.nearTransactions).toEqual([expense]);
    }
  });

  it("ignores candidates further than the window, or with a different amount, account or direction", () => {
    for (const offset of [-3, 3, 30]) {
      const far = findInboxMatches({ ...alert, date: addDays(expense.date, offset) }, [expense], []);
      expect(far.nearTransactions).toEqual([]);
    }
    const tomorrow = { ...alert, date: addDays(expense.date, 1) };
    expect(
      findInboxMatches({ ...tomorrow, amount: alert.amount + 0.01 }, [expense], []).nearTransactions,
    ).toEqual([]);
    expect(findInboxMatches({ ...tomorrow, direction: "credit" }, [expense], []).nearTransactions).toEqual(
      [],
    );
    expect(findInboxMatches({ ...tomorrow, accountId: "acc_other" }, [expense], []).nearTransactions).toEqual(
      [],
    );
  });

  it("handles month and year boundaries and the window parameter", () => {
    const tx = { ...expense, date: "2026-12-31" };
    expect(findInboxMatches({ ...alert, date: "2027-01-02" }, [tx], []).nearTransactions).toEqual([tx]);
    expect(findInboxMatches({ ...alert, date: "2027-01-02" }, [tx], [], 1).nearTransactions).toEqual([]);
  });

  it("flags nearby Inbox entries but never the item itself", () => {
    const other = { ...item, id: crypto.randomUUID(), date: "2026-09-30" };
    const result = findInboxMatches(item, [], [item, other]);
    expect(result.inbox).toEqual([]);
    expect(result.nearInbox).toEqual([other]);
  });
});
