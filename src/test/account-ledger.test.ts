import { expect, it } from "vitest";
import { accountLedger, accountLedgerPreview, personPortalStatement } from "../lib/account-ledger";
import { makeTx } from "../state/store-model";
import { balancesAsOf, netWorthAsOf, netWorthSeries } from "../lib/ledger";
import { fixture } from "./fixtures/ledger";

it("isolates one account and carries its opening balance through chronological entries", () => {
  const ledger = accountLedger(fixture.accounts[0], fixture.transactions, "2026-09-30");
  expect(ledger.openingBalance).toBe(10000);
  expect(ledger.entries.map((entry) => entry.transaction.description)).toEqual(["Earnings", "Lunch"]);
  expect(ledger.entries.map((entry) => entry.balance)).toEqual([20000, 19989.99]);
  expect(ledger.closingBalance).toBe(
    balancesAsOf(fixture.accounts, fixture.people, fixture.transactions, "2026-09-30").get("acc_hdfc"),
  );
});

it("starts a recent preview with the previous day's closing balance and includes its first day in full", () => {
  const lunch = fixture.transactions.find((transaction) => transaction.description === "Lunch")!;
  const additional = {
    ...lunch,
    id: "tx_second_expense",
    amount: 5,
    lines: [
      { ledgerId: "acc_hdfc", debit: 0, credit: 5 },
      { ledgerId: "exp_others", debit: 5, credit: 0 },
    ],
  };
  const preview = accountLedgerPreview(
    fixture.accounts[0],
    [...fixture.transactions, additional],
    "2026-09-30",
    1,
  );
  expect(preview.totalEntries).toBe(3);
  expect(preview.entries).toHaveLength(2);
  expect(preview.openingDate).toBe("2026-09-26");
  expect(preview.openingBalance).toBe(20000);
  expect(preview.entries.at(-1)?.balance).toBe(19984.99);
});

it("uses a person's split share in a recent preview opening and keeps empty ledgers readable", () => {
  const preview = accountLedgerPreview(fixture.people[0], fixture.transactions, "2026-09-30", 1);
  expect(preview.openingDate).toBe("2026-09-28");
  expect(preview.openingBalance).toBe(770);
  expect(preview.entries[0].balance).toBe(870);
  const empty = accountLedgerPreview(fixture.accounts[2], fixture.transactions, "2026-09-30", 10);
  expect(empty.entries).toEqual([]);
  expect(empty.openingBalance).toBe(0);
  expect(empty.openingDate).toBe("2026-04-01");
});

it("uses only the selected person's share of a split and handles a negative opening", () => {
  const friends = accountLedger(fixture.people[0], fixture.transactions, "2026-09-30");
  expect(friends.entries.map(({ debit, credit, balance }) => ({ debit, credit, balance }))).toEqual([
    { debit: 770, credit: 0, balance: 770 },
    { debit: 100, credit: 0, balance: 870 },
  ]);
  const alex = accountLedger(fixture.people[1], fixture.transactions, "2026-09-30");
  expect(alex.openingBalance).toBe(-100);
  expect(alex.entries[0].credit).toBe(100);
  expect(alex.closingBalance).toBe(-200);
});

it("sums repeated allocations in paise and preserves zero-net activity", () => {
  const transaction = {
    ...fixture.transactions[0],
    lines: [
      { ledgerId: "acc_idfc", debit: 0.1, credit: 0 },
      { ledgerId: "acc_idfc", debit: 0.2, credit: 0 },
      { ledgerId: "acc_idfc", debit: 0, credit: 0.3 },
    ],
  };
  const ledger = accountLedger(fixture.accounts[2], [transaction], "2026-09-30");
  expect(ledger.entries).toHaveLength(1);
  expect(ledger.totalDebit).toBe(0.3);
  expect(ledger.totalCredit).toBe(0.3);
  expect(ledger.closingBalance).toBe(0);
});

it("excludes entries after the balance date and keeps an empty ledger's opening", () => {
  const before = accountLedger(fixture.accounts[0], fixture.transactions, "2026-09-24");
  expect(before.entries).toEqual([]);
  expect(before.closingBalance).toBe(10000);
  const empty = accountLedger(fixture.accounts[2], fixture.transactions, "2026-09-30");
  expect(empty.entries).toEqual([]);
  expect(empty.closingBalance).toBe(0);
});

it("matches netWorthAsOf across chronological dates in a single pass", () => {
  const dates = ["2026-03-31", "2026-04-01", "2026-09-25", "2026-09-28", "2026-09-30"];
  const series = netWorthSeries(fixture.accounts, fixture.people, fixture.transactions, dates);
  expect(series).toEqual(
    dates.map((date) => netWorthAsOf(fixture.accounts, fixture.people, fixture.transactions, date)),
  );
});

it("breaks same-day ties in SQLite BINARY id order, like the server portal statement", () => {
  const person = fixture.people.find((p) => p.id === "per_friends")!;
  const txs = ["tx_a", "tx__x", "tx_B"].map((id, index) =>
    makeTx(
      {
        type: "transfer",
        date: "2026-10-15",
        description: id,
        amount: 10 * (index + 1),
        accountId: "acc_hdfc",
        toAccountId: person.id,
      },
      id,
    ),
  );
  const binary = ["tx_B", "tx__x", "tx_a"];
  expect(personPortalStatement(person, txs).entries.map((e) => e.id)).toEqual(binary);
  expect(accountLedger(person, txs, "2026-10-15").entries.map((e) => e.transaction.id)).toEqual(binary);
});
