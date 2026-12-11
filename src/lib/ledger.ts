import { categoryAncestors, categoryIsWithin } from "../../shared/categories";
import type { Account, Category, JournalLine, Person, Transaction, SimpleTxType } from "../types";
import { r2 } from "./format";

/**
 * Double-entry helpers.
 *
 * Every transaction owns a balanced journal entry (Σ debit = Σ credit). Ledger ids are one of:
 *   - an asset account          (acc_*)  debit increases, credit decreases
 *   - a person account          (per_*)  net debit => they owe you, net credit => you owe them
 *   - an expense category       (exp_*)  debit = spending
 *   - an income category        (inc_*)  credit = income
 * All balances and reports are derived from journal lines — nothing is stored twice.
 */

/** Default to the latest month with entries, excluding future months. */
export function defaultActivityMonth(txs: Pick<Transaction, "date">[], today: string): string {
  const currentMonth = today.slice(0, 7);
  let latest = "";
  for (const tx of txs) {
    const month = tx.date.slice(0, 7);
    if (month <= currentMonth && month > latest) latest = month;
  }
  return latest || currentMonth;
}

export function buildLines(
  type: SimpleTxType,
  amount: number,
  accountId: string,
  opts: { categoryId?: string; toAccountId?: string },
): JournalLine[] {
  const a = r2(amount);
  if (type === "expense") {
    return [
      { ledgerId: opts.categoryId!, debit: a, credit: 0 },
      { ledgerId: accountId, debit: 0, credit: a },
    ];
  }
  if (type === "income") {
    return [
      { ledgerId: accountId, debit: a, credit: 0 },
      { ledgerId: opts.categoryId!, debit: 0, credit: a },
    ];
  }
  return [
    { ledgerId: opts.toAccountId!, debit: a, credit: 0 },
    { ledgerId: accountId, debit: 0, credit: a },
  ];
}

const paise = (rupees: number) => Math.round(rupees * 100);

export function isBalanced(lines: JournalLine[]): boolean {
  const d = lines.reduce((s, l) => s + paise(l.debit), 0);
  const c = lines.reduce((s, l) => s + paise(l.credit), 0);
  return d === c;
}

export function categoryPath(id: string | undefined, categories: Category[]): string {
  if (!id) return "—";
  const path = categoryAncestors(id, categories).reverse();
  return path.map((category) => category.name).join(" › ") || id;
}

export function ledgerName(
  id: string,
  accounts: Account[],
  people: Person[],
  categories: Category[],
): string {
  const a = accounts.find((x) => x.id === id);
  if (a) return a.name;
  const p = people.find((x) => x.id === id);
  if (p) return p.name;
  return categoryPath(id, categories);
}

export type LedgerKind = "asset" | "person" | "expense" | "income";
export function ledgerKind(id: string): LedgerKind {
  if (id.startsWith("acc_")) return "asset";
  if (id.startsWith("per_")) return "person";
  if (id.startsWith("inc_")) return "income";
  return "expense";
}

/** Balances for every asset + person ledger as of a date (inclusive). */
export function balancesAsOf(
  accounts: Account[],
  people: Person[],
  txs: Transaction[],
  asOf: string,
): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of accounts) if (a.openedOn <= asOf) m.set(a.id, paise(a.openingBalance));
  for (const p of people) if (p.openedOn <= asOf) m.set(p.id, paise(p.openingBalance));
  for (const t of txs) {
    if (t.date > asOf) continue;
    for (const l of t.lines) {
      if (m.has(l.ledgerId)) m.set(l.ledgerId, (m.get(l.ledgerId) ?? 0) + paise(l.debit) - paise(l.credit));
    }
  }
  for (const [id, total] of m) m.set(id, total / 100);
  return m;
}

export interface NetWorth {
  accounts: number;
  receivables: number;
  payables: number;
  net: number;
}

/** Net worth = tracked account balances + receivables − payables. */
export function netWorthAsOf(
  accounts: Account[],
  people: Person[],
  txs: Transaction[],
  asOf: string,
): NetWorth {
  const b = balancesAsOf(accounts, people, txs, asOf);
  let acc = 0;
  let rec = 0;
  let pay = 0;
  for (const a of accounts) acc += b.get(a.id) ?? 0;
  for (const p of people) {
    const v = b.get(p.id) ?? 0;
    if (v > 0) rec += v;
    else pay += -v;
  }
  return { accounts: r2(acc), receivables: r2(rec), payables: r2(pay), net: r2(acc + rec - pay) };
}

/** Net worth evaluated at chronological asOf dates in a single sorted pass over transactions. */
export function netWorthSeries(
  accounts: Account[],
  people: Person[],
  txs: Transaction[],
  dates: string[],
): NetWorth[] {
  const running = new Map<string, number>();
  for (const a of accounts) running.set(a.id, paise(a.openingBalance));
  for (const p of people) running.set(p.id, paise(p.openingBalance));
  const sortedTxs = [...txs].sort((a, b) => a.date.localeCompare(b.date));
  const sortedDates = dates
    .map((asOf, index) => ({ asOf, index }))
    .sort((a, b) => a.asOf.localeCompare(b.asOf));
  const results = new Array<NetWorth>(dates.length);
  let txIndex = 0;

  for (const { asOf, index } of sortedDates) {
    while (txIndex < sortedTxs.length && sortedTxs[txIndex].date <= asOf) {
      for (const l of sortedTxs[txIndex].lines) {
        if (running.has(l.ledgerId))
          running.set(l.ledgerId, (running.get(l.ledgerId) ?? 0) + paise(l.debit) - paise(l.credit));
      }
      txIndex += 1;
    }
    let acc = 0;
    let rec = 0;
    let pay = 0;
    for (const a of accounts) if (a.openedOn <= asOf) acc += running.get(a.id) ?? 0;
    for (const p of people) {
      if (p.openedOn > asOf) continue;
      const v = running.get(p.id) ?? 0;
      if (v > 0) rec += v;
      else pay += -v;
    }
    results[index] = {
      accounts: acc / 100,
      receivables: rec / 100,
      payables: pay / 100,
      net: (acc + rec - pay) / 100,
    };
  }
  return results;
}

export interface MonthFlow {
  month: string;
  income: number;
  expense: number;
  net: number;
}

/** Income = credits to income categories; expense = debits to expense categories. Transfers never count. */
export function monthlyFlows(txs: Transaction[], months: string[]): MonthFlow[] {
  const map = new Map<string, { income: number; expense: number }>(
    months.map((m) => [m, { income: 0, expense: 0 }]),
  );
  for (const t of txs) {
    const f = map.get(t.date.slice(0, 7));
    if (!f) continue;
    for (const l of t.lines) {
      const k = ledgerKind(l.ledgerId);
      if (k === "income") f.income += paise(l.credit) - paise(l.debit);
      else if (k === "expense") f.expense += paise(l.debit) - paise(l.credit);
    }
  }
  return months.map((m) => {
    const f = map.get(m)!;
    return { month: m, income: f.income / 100, expense: f.expense / 100, net: (f.income - f.expense) / 100 };
  });
}

/** Income and expense over an inclusive date range, using the same rules as `monthlyFlows`. */
export function flowsBetween(
  txs: Transaction[],
  from: string,
  to: string,
): { income: number; expense: number; net: number } {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (t.date < from || t.date > to) continue;
    for (const l of t.lines) {
      const k = ledgerKind(l.ledgerId);
      if (k === "income") income += paise(l.credit) - paise(l.debit);
      else if (k === "expense") expense += paise(l.debit) - paise(l.credit);
    }
  }
  return { income: income / 100, expense: expense / 100, net: (income - expense) / 100 };
}

/**
 * The previous month's matching day range for a month-to-date comparison: day 1 through the same
 * day-of-month, clamped to the previous month's length (e.g. 31 March compares with 1–28/29 Feb).
 */
export function previousMonthToDate(today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number);
  const prevYear = m === 1 ? y - 1 : y;
  const prevMonth = m === 1 ? 12 : m - 1;
  const daysInPrev = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const key = `${String(prevYear).padStart(4, "0")}-${String(prevMonth).padStart(2, "0")}`;
  return { from: `${key}-01`, to: `${key}-${String(Math.min(d, daysInPrev)).padStart(2, "0")}` };
}

/** Totals per leaf category over a set of months. */
export function categoryTotals(
  txs: Transaction[],
  kind: "expense" | "income",
  months: Set<string>,
): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of txs) {
    if (!months.has(t.date.slice(0, 7))) continue;
    for (const l of t.lines) {
      if (ledgerKind(l.ledgerId) !== kind) continue;
      const v = kind === "expense" ? paise(l.debit) - paise(l.credit) : paise(l.credit) - paise(l.debit);
      m.set(l.ledgerId, (m.get(l.ledgerId) ?? 0) + v);
    }
  }
  for (const [id, total] of m) m.set(id, total / 100);
  return m;
}

/** Net-worth effect of a single transaction (what actually changes in net worth). */
export function netWorthImpact(t: Transaction): number {
  let v = 0;
  for (const l of t.lines) {
    const k = ledgerKind(l.ledgerId);
    if (k === "income") v += paise(l.credit) - paise(l.debit);
    if (k === "expense") v -= paise(l.debit) - paise(l.credit);
  }
  return v / 100;
}

/** Does this transaction touch the given asset/person ledger? */
export function touches(t: Transaction, ledgerId: string): boolean {
  return t.lines.some((l) => l.ledgerId === ledgerId);
}

/** Signed effect on a given ledger (debit − credit). */
export function effectOn(t: Transaction, ledgerId: string): number {
  return (
    t.lines.filter((l) => l.ledgerId === ledgerId).reduce((s, l) => s + paise(l.debit) - paise(l.credit), 0) /
    100
  );
}

/** Category totals and full entry value, independent of the display type. */
export function transactionAmounts(t: Pick<Transaction, "lines">) {
  let income = 0,
    expense = 0,
    total = 0;
  for (const line of t.lines) {
    total += Math.round(line.credit * 100);
    if (ledgerKind(line.ledgerId) === "income")
      income += Math.round(line.credit * 100) - Math.round(line.debit * 100);
    if (ledgerKind(line.ledgerId) === "expense")
      expense += Math.round(line.debit * 100) - Math.round(line.credit * 100);
  }
  return { income: income / 100, expense: expense / 100, total: total / 100 };
}

/** Earliest opening or entry date, including an empty ledger's current India date. */
export function ledgerStartDate(
  state: { accounts: Account[]; people: Person[]; transactions: Transaction[] },
  today: string,
): string {
  return [
    ...state.accounts.map((account) => account.openedOn),
    ...state.people.map((person) => person.openedOn),
    ...state.transactions.map((tx) => tx.date),
  ].reduce((earliest, date) => (date < earliest ? date : earliest), today);
}

/** Roll up every direct allocation once, including historical entries on parent categories. */
export function categoryReport(
  categories: Category[],
  kind: "expense" | "income",
  totals: Map<string, number>,
) {
  const parents = categories
    .filter((category) => category.kind === kind && category.parentId === null)
    .map((p) => {
      const kids = categories
        .filter((category) => category.kind === kind && categoryIsWithin(category.id, p.id, categories))
        .map((c) => ({ c, v: totals.get(c.id) ?? 0 }))
        .filter((row) => row.v > 0)
        .sort((a, b) => b.v - a.v);
      return { p, kids, v: r2(kids.reduce((sum, row) => sum + row.v, 0)) };
    })
    .filter((row) => row.v > 0)
    .sort((a, b) => b.v - a.v);
  return { parents, total: r2(parents.reduce((sum, row) => sum + row.v, 0)) };
}
