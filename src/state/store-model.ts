import { r2 } from "../lib/format";
import { buildLines, transactionAmounts, ledgerKind } from "../lib/ledger";
import type { Account, Category, Person, Transaction, SimpleTxType, JournalLine } from "../types";

export interface AppState {
  accounts: Account[];
  people: Person[];
  categories: Category[];
  transactions: Transaction[];
}

export const initial: AppState = { accounts: [], people: [], categories: [], transactions: [] };

export interface SimpleTransactionInput {
  type: SimpleTxType;
  date: string;
  description: string;
  amount: number;
  grossAmount?: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  categoryIds?: string[];
  note?: string;
  source?: "manual" | "import";
}

export interface SplitTransactionInput {
  type: "split";
  date: string;
  description: string;
  note?: string;
  source?: "manual" | "import";
  lines: JournalLine[];
}
export type NewTransactionInput = SimpleTransactionInput | SplitTransactionInput;

type Action =
  | { type: "replace"; state: AppState }
  | { type: "replace_catalog"; catalog: Omit<AppState, "transactions"> }
  | { type: "delete_tx"; id: string }
  | { type: "add_tx"; tx: Transaction }
  | { type: "update_tx"; tx: Transaction }
  | { type: "add_account"; account: Account }
  | { type: "add_person"; person: Person };

export const nextId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;

export function makeTx(i: NewTransactionInput, id: string): Transaction {
  if (i.type === "split") {
    const lines = i.lines.map((line) => ({ ...line }));
    const debitIds = new Set<string>();
    const creditIds = new Set<string>();
    let debits = 0,
      credits = 0;
    for (const line of lines) {
      const paise = Math.round((line.debit || line.credit) * 100);
      const sideIds = line.debit > 0 ? debitIds : creditIds;
      if (
        !Number.isFinite(line.debit) ||
        !Number.isFinite(line.credit) ||
        (ledgerKind(line.ledgerId) === "income" && line.debit > 0) ||
        (ledgerKind(line.ledgerId) === "expense" && line.credit > 0) ||
        !line.ledgerId ||
        sideIds.has(line.ledgerId) ||
        !Number.isSafeInteger(paise) ||
        paise <= 0 ||
        line.debit > 0 === line.credit > 0 ||
        line.debit < 0 ||
        line.credit < 0 ||
        Math.abs((line.debit + line.credit) * 100 - paise) > 0.000001
      ) {
        throw new Error("Invalid split allocation.");
      }
      sideIds.add(line.ledgerId);
      if (line.debit) debits += paise;
      else credits += paise;
    }
    if (
      lines.length < 3 ||
      !Number.isSafeInteger(debits) ||
      !Number.isSafeInteger(credits) ||
      debits !== credits
    )
      throw new Error("Split totals must balance.");
    const categoryIds = lines
      .filter((l) => l.ledgerId.startsWith("exp_") || l.ledgerId.startsWith("inc_"))
      .map((l) => l.ledgerId);
    return {
      id,
      type: "split",
      date: i.date,
      description: i.description.trim(),
      amount: transactionAmounts({ lines }).total,
      accountId: lines.find((l) => l.credit)?.ledgerId ?? "",
      categoryIds,
      categoryId: categoryIds[0],
      note: i.note?.trim() || undefined,
      source: i.source ?? "manual",
      lines,
    };
  }
  return {
    id,
    date: i.date,
    type: i.type,
    description: i.description.trim(),
    amount: r2(i.amount),
    grossAmount: i.grossAmount,
    accountId: i.accountId,
    toAccountId: i.type === "transfer" ? i.toAccountId : undefined,
    categoryId: i.type === "transfer" ? undefined : i.categoryId,
    categoryIds: i.type === "transfer" ? undefined : i.categoryIds,
    note: i.note?.trim() || undefined,
    source: i.source ?? "manual",
    lines: buildLines(i.type, i.amount, i.accountId, {
      categoryId: i.categoryId,
      toAccountId: i.toAccountId,
    }),
  };
}

const byDateDesc = (a: Transaction, b: Transaction) =>
  a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1;

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "replace":
      return action.state;
    case "replace_catalog":
      return { ...state, ...action.catalog };
    case "delete_tx":
      return { ...state, transactions: state.transactions.filter((tx) => tx.id !== action.id) };
    case "add_tx":
      return {
        ...state,
        transactions: [action.tx, ...state.transactions.filter((tx) => tx.id !== action.tx.id)].sort(
          byDateDesc,
        ),
      };
    case "update_tx":
      return {
        ...state,
        transactions: state.transactions
          .map((tx) => (tx.id === action.tx.id ? action.tx : tx))
          .sort(byDateDesc),
      };
    case "add_account":
      return { ...state, accounts: [...state.accounts, action.account] };
    case "add_person":
      return { ...state, people: [...state.people, action.person] };
  }
}
