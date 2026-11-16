import type { InboxItem } from "./inbox";
import { toPaise } from "./money";

type MovementTransaction = {
  id: string;
  date: string;
  description: string;
  lines: { ledgerId: string; credit: number; debit: number }[];
};
const key = (date: string, account: string, direction: string, amount: number) =>
  JSON.stringify([date, account, direction, amount]);

/** Index once per snapshot, rather than scanning the entire ledger for each Inbox row. */
export function createInboxMatchIndex(transactions: MovementTransaction[], inbox: InboxItem[]) {
  const ledgerMatches = new Map<string, MovementTransaction[]>();
  const inboxMatches = new Map<string, InboxItem[]>();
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
        const movementKey = key(tx.date, account, direction, amount);
        const matches = ledgerMatches.get(movementKey) ?? [];
        matches.push(tx);
        ledgerMatches.set(movementKey, matches);
      }
    }
  }
  for (const item of inbox) {
    const movementKey = key(item.date, item.accountId, item.direction, toPaise(item.amount));
    const matches = inboxMatches.get(movementKey) ?? [];
    matches.push(item);
    inboxMatches.set(movementKey, matches);
  }
  // Candidates are warnings, never proof that an event is a duplicate.
  return (item: InboxItem) => {
    const movementKey = key(item.date, item.accountId, item.direction, toPaise(item.amount));
    return {
      transactions: ledgerMatches.get(movementKey) ?? [],
      inbox: (inboxMatches.get(movementKey) ?? []).filter((other) => other.id !== item.id),
    };
  };
}

export function findInboxMatches(item: InboxItem, transactions: MovementTransaction[], inbox: InboxItem[]) {
  return createInboxMatchIndex(transactions, inbox)(item);
}
