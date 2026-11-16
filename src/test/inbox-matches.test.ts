import { expect, it } from "vitest";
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
