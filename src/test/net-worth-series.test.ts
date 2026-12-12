import { expect, it } from "vitest";
import { addDays } from "../lib/format";
import { netWorthAsOf, netWorthSeries } from "../lib/ledger";
import type { Account, Person, Transaction } from "../types";

/** Small deterministic PRNG so failures are reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scenario(seed: number) {
  const random = mulberry32(seed);
  const int = (n: number) => Math.floor(random() * n);
  const start = "2025-01-01";
  const day = (offset: number) => addDays(start, offset);
  const rupees = () => (int(2_000_000) - 500_000) / 100; // includes paise and negatives
  const accounts: Account[] = Array.from({ length: 4 }, (_, i) => ({
    id: `acc_${i}`,
    name: `Account ${i}`,
    kind: "bank",
    openingBalance: rupees(),
    // Some accounts open well after the series starts.
    openedOn: day(i === 0 ? 0 : int(400)),
  }));
  const people: Person[] = Array.from({ length: 3 }, (_, i) => ({
    id: `per_${i}`,
    name: `Person ${i}`,
    openingBalance: rupees(),
    openedOn: day(int(400)),
  }));
  const ledgers = [...accounts.map((a) => a.id), ...people.map((p) => p.id), "exp_food", "inc_salary"];
  const transactions: Transaction[] = Array.from({ length: 60 }, (_, i) => {
    const from = ledgers[int(ledgers.length)];
    let to = ledgers[int(ledgers.length)];
    if (to === from) to = from === "exp_food" ? "inc_salary" : "exp_food";
    const amount = (1 + int(5_000_000)) / 100;
    return {
      id: `tx_${seed}_${i}`,
      date: day(int(450)),
      type: "split",
      description: "",
      amount,
      lines: [
        { ledgerId: to, debit: amount, credit: 0 },
        { ledgerId: from, debit: 0, credit: amount },
      ],
    } as Transaction;
  });
  // Unsorted, duplicated dates spanning before the ledger, every opening date, and after the last entry.
  const dates = [
    day(-10),
    ...accounts.map((a) => a.openedOn),
    ...accounts.map((a) => addDays(a.openedOn, -1)),
    ...people.map((p) => p.openedOn),
    ...Array.from({ length: 15 }, () => day(int(500))),
    day(1000),
  ];
  return { accounts, people, transactions, dates };
}

it.each(Array.from({ length: 25 }, (_, i) => i + 1))(
  "netWorthSeries agrees with netWorthAsOf for every date (seed %i)",
  (seed) => {
    const { accounts, people, transactions, dates } = scenario(seed);
    const series = netWorthSeries(accounts, people, transactions, dates);
    expect(series).toEqual(dates.map((date) => netWorthAsOf(accounts, people, transactions, date)));
  },
);
