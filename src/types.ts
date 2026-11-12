export type SimpleTxType = "expense" | "income" | "transfer";
export type TxType = SimpleTxType | "split";
export type AccountKind = "bank" | "cash" | "wallet" | "giftcard" | "other";

/** An asset account (bank, cash, wallet, gift-card balance). Balance = debits − credits (+ opening). */
export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  openingBalance: number;
  openedOn: string;
  detail?: string;
  archived?: boolean;
}

/**
 * One account per person. Positive balance => they owe you (receivable).
 * Negative balance => you owe them (payable). Direction is always derived.
 */
export interface Person {
  id: string;
  name: string;
  openingBalance: number;
  openedOn: string;
  archived?: boolean;
}

/** Income / expense categories are also ledger accounts, nested via parentId. */
export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  kind: "expense" | "income";
  archived?: boolean;
}

/** One side of a journal entry. Exactly one of debit / credit is non-zero. */
export interface JournalLine {
  ledgerId: string;
  debit: number;
  credit: number;
}

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: TxType;
  description: string;
  amount: number;
  /** Full CSV split value when amount contains only the classified income/expense portion. */
  grossAmount?: number;
  /** Expense paid from / income received into / transfer source */
  accountId: string;
  /** Transfers only: destination */
  toAccountId?: string;
  categoryId?: string;
  /** All categories represented when an imported row has a split allocation. */
  categoryIds?: string[];
  note?: string;
  source: "manual" | "import";
  /** The journal entry. This (not the fields above) is what balances and reports derive from. */
  lines: JournalLine[];
}

export type Page =
  "overview" | "inbox" | "transactions" | "ledger" | "reports" | "accounts" | "checkpoints" | "settings";
