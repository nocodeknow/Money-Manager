import type { AppState } from "../../state/store-model";
import { makeTx } from "../../state/store-model";

// Synthetic records only. Tests do not depend on personal migration files.
export const seedAccounts: AppState["accounts"] = [
  { id: "acc_hdfc", name: "HDFC", kind: "bank", openingBalance: 10000, openedOn: "2026-04-01" },
  { id: "acc_kotak", name: "Kotak", kind: "bank", openingBalance: 1000, openedOn: "2026-04-01" },
  { id: "acc_idfc", name: "IDFC", kind: "bank", openingBalance: 0, openedOn: "2026-04-01" },
  { id: "acc_amazon", name: "Gift card", kind: "giftcard", openingBalance: 0, openedOn: "2026-04-01" },
];
export const seedPeople: AppState["people"] = [
  { id: "per_friends", name: "Friends", openingBalance: 0, openedOn: "2026-04-01" },
  { id: "per_alex", name: "Alex", openingBalance: -100, openedOn: "2026-04-01" },
];
export const seedCategories: AppState["categories"] = [
  { id: "exp_daily", name: "Daily expenses", kind: "expense", parentId: null },
  { id: "exp_others", name: "Others", kind: "expense", parentId: "exp_daily" },
  { id: "inc_earnings", name: "Earnings", kind: "income", parentId: null },
];
export const seedTransactions = [
  makeTx(
    {
      type: "transfer",
      date: "2026-09-28",
      description: "Shared settlement",
      amount: 100,
      accountId: "per_alex",
      toAccountId: "per_friends",
      source: "import",
    },
    "tx_transfer",
  ),
  makeTx(
    {
      type: "split",
      date: "2026-09-27",
      description: "Shared dinner",
      source: "import",
      lines: [
        { ledgerId: "acc_kotak", credit: 1000, debit: 0 },
        { ledgerId: "exp_others", debit: 230, credit: 0 },
        { ledgerId: "per_friends", debit: 770, credit: 0 },
      ],
    },
    "tx_split",
  ),
  makeTx(
    {
      type: "expense",
      date: "2026-09-26",
      description: "Lunch",
      amount: 10.01,
      accountId: "acc_hdfc",
      categoryId: "exp_others",
      source: "import",
    },
    "tx_expense",
  ),
  makeTx(
    {
      type: "income",
      date: "2026-09-25",
      description: "Earnings",
      amount: 10000,
      accountId: "acc_hdfc",
      categoryId: "inc_earnings",
      source: "import",
    },
    "tx_income",
  ),
];
export const fixture: AppState = {
  accounts: seedAccounts,
  people: seedPeople,
  categories: seedCategories,
  transactions: seedTransactions,
};
