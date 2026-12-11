import type { InboxItem } from "./inbox";
import { toPaise } from "./money";

type MovementTransaction = {
  id: string;
  date: string;
  description: string;
  lines: { ledgerId: string; credit: number; debit: number }[];
};

/** Bank alerts often post a day or two away from the date the entry was recorded. */
export const POSSIBLE_DUPLICATE_WINDOW_DAYS = 2;

export interface InboxMatches<T extends MovementTransaction = MovementTransaction> {
  /** Same date, account, direction and amount. */
  transactions: T[];
  /** Other Inbox entries with the same date, account, direction and amount. */
  inbox: InboxItem[];
  /** Same account, direction and amount on a different date within the window (possible duplicates). */
  nearTransactions: T[];
  /** Other Inbox entries with the same account, direction and amount on a nearby, different date. */
  nearInbox: InboxItem[];
}

const movementKey = (account: string, direction: string, amount: number) =>
  JSON.stringify([account, direction, amount]);
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);

type Dated<T> = { day: number; date: string; value: T };

/**
 * Index once per snapshot, rather than scanning the entire ledger for each Inbox row.
 * `transactions`/`inbox` keep exact-date semantics; `near*` add same-movement candidates within
 * ±`windowDays` (excluding the exact date) so callers can word them as possible duplicates.
 */
export function createInboxMatchIndex<T extends MovementTransaction>(
  transactions: T[],
  inbox: InboxItem[],
  windowDays = POSSIBLE_DUPLICATE_WINDOW_DAYS,
) {
  const ledgerMatches = new Map<string, Dated<T>[]>();
  const inboxMatches = new Map<string, Dated<InboxItem>[]>();
  for (const tx of transactions) {
    const movements = new Map<string, { debit: number; credit: number }>();
    for (const line of tx.lines) {
      const totals = movements.get(line.ledgerId) ?? { debit: 0, credit: 0 };
      totals.debit += toPaise(line.debit);
      totals.credit += toPaise(line.credit);
      movements.set(line.ledgerId, totals);
    }
    for (const [account, totals] of movements) {
      for (const direction of ["debit", "credit"] as const) {
        const amount = direction === "debit" ? totals.credit : totals.debit;
        if (amount <= 0) continue;
        const key = movementKey(account, direction, amount);
        const matches = ledgerMatches.get(key) ?? [];
        matches.push({ day: dayNumber(tx.date), date: tx.date, value: tx });
        ledgerMatches.set(key, matches);
      }
    }
  }
  for (const item of inbox) {
    const key = movementKey(item.accountId, item.direction, toPaise(item.amount));
    const matches = inboxMatches.get(key) ?? [];
    matches.push({ day: dayNumber(item.date), date: item.date, value: item });
    inboxMatches.set(key, matches);
  }
  const split = <V>(candidates: Dated<V>[], item: InboxItem) => {
    const day = dayNumber(item.date);
    const exact: V[] = [];
    const near: V[] = [];
    for (const candidate of candidates) {
      if (candidate.date === item.date) exact.push(candidate.value);
      else if (Math.abs(candidate.day - day) <= windowDays) near.push(candidate.value);
    }
    return { exact, near };
  };
  // Candidates are warnings, never proof that an event is a duplicate.
  return (item: InboxItem): InboxMatches<T> => {
    const key = movementKey(item.accountId, item.direction, toPaise(item.amount));
    const ledger = split(ledgerMatches.get(key) ?? [], item);
    const others = split(
      (inboxMatches.get(key) ?? []).filter((other) => other.value.id !== item.id),
      item,
    );
    return {
      transactions: ledger.exact,
      inbox: others.exact,
      nearTransactions: ledger.near,
      nearInbox: others.near,
    };
  };
}

export function findInboxMatches<T extends MovementTransaction>(
  item: InboxItem,
  transactions: T[],
  inbox: InboxItem[],
  windowDays = POSSIBLE_DUPLICATE_WINDOW_DAYS,
) {
  return createInboxMatchIndex(transactions, inbox, windowDays)(item);
}
