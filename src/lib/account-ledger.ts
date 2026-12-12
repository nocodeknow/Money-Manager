import type { PortalStatement } from "../../shared/portal";
import { compareIds } from "../../shared/snapshot";
import type { Account, Category, Person, Transaction } from "../types";
import { ledgerName } from "./ledger";
import { addDays } from "./format";

/** Other ledgers in this entry, without repeating the selected account/person. */
export function counterLedgerLabel(
  transaction: Transaction,
  selectedId: string,
  accounts: Account[],
  people: Person[],
  categories: Category[],
) {
  const ids = [
    ...new Set(transaction.lines.filter((line) => line.ledgerId !== selectedId).map((line) => line.ledgerId)),
  ];
  return ids.map((id) => ledgerName(id, accounts, people, categories)).join(" · ") || "—";
}

export interface AccountLedgerEntry {
  transaction: Transaction;
  debit: number;
  credit: number;
  balance: number;
}

/**
 * Each row contains only the selected ledger's allocations, including split entries.
 * Same-day ties use SQLite BINARY id order (`compareIds`) so running balances match the server.
 */
export function accountLedger(ledger: Account | Person, transactions: Transaction[], asOf: string) {
  let balance = ledger.openedOn <= asOf ? Math.round(ledger.openingBalance * 100) : 0;
  const openingBalance = balance / 100;
  const entries: AccountLedgerEntry[] = [];
  const ordered = transactions
    .filter((transaction) => transaction.date <= asOf)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || compareIds(a.id, b.id));
  let totalDebit = 0;
  let totalCredit = 0;
  for (const transaction of ordered) {
    const allocations = transaction.lines.filter((line) => line.ledgerId === ledger.id);
    if (!allocations.length) continue;
    const debit = allocations.reduce((sum, line) => sum + Math.round(line.debit * 100), 0);
    const credit = allocations.reduce((sum, line) => sum + Math.round(line.credit * 100), 0);
    balance += debit - credit;
    totalDebit += debit;
    totalCredit += credit;
    entries.push({ transaction, debit: debit / 100, credit: credit / 100, balance: balance / 100 });
  }
  return {
    openingBalance,
    entries,
    totalDebit: totalDebit / 100,
    totalCredit: totalCredit / 100,
    closingBalance: balance / 100,
  };
}

/** Latest entries in chronological order; keep the first day whole so its opening balance reconciles. */
export function accountLedgerPreview(
  ledger: Account | Person,
  transactions: Transaction[],
  asOf: string,
  limit: number,
) {
  const statement = accountLedger(ledger, transactions, asOf);
  let start = Math.max(0, statement.entries.length - Math.max(1, Math.floor(limit)));
  while (
    start > 0 &&
    statement.entries[start - 1].transaction.date === statement.entries[start].transaction.date
  )
    start--;
  const entries = statement.entries.slice(start);
  const openingDate = entries[0]?.transaction.date ?? ledger.openedOn;
  const openingBalance = entries.length
    ? accountLedger(ledger, transactions, addDays(openingDate, -1)).closingBalance
    : statement.openingBalance;
  return { ...statement, entries, openingDate, openingBalance, totalEntries: statement.entries.length };
}

/**
 * Build a client portal statement for any person directly from ledger transactions, one row per journal line.
 * Ordering mirrors the server's `ORDER BY t.date,t.id,j.position` (SQLite BINARY collation).
 */
export function personPortalStatement(person: Person, transactions: Transaction[]): PortalStatement {
  let balance = Math.round(person.openingBalance * 100);
  const ordered = transactions.slice().sort((a, b) => a.date.localeCompare(b.date) || compareIds(a.id, b.id));
  const entries: PortalStatement["entries"] = [];
  for (const transaction of ordered) {
    for (const line of transaction.lines) {
      if (line.ledgerId !== person.id) continue;
      const debitPaise = Math.round(line.debit * 100);
      const creditPaise = Math.round(line.credit * 100);
      balance += debitPaise - creditPaise;
      entries.push({
        id: transaction.id,
        date: transaction.date,
        description: transaction.description,
        debit: debitPaise / 100,
        credit: creditPaise / 100,
        balance: balance / 100,
      });
    }
  }
  return {
    id: person.id,
    name: person.name,
    openedOn: person.openedOn,
    openingBalance: person.openingBalance,
    closingBalance: balance / 100,
    entries,
  };
}
