import { Fragment, useCallback } from "react";
import { fmtDate, inr } from "../lib/format";
import { categoryPath, effectOn, ledgerName, transactionAmounts } from "../lib/ledger";
import { useLedgerStore } from "../store";
import type { Transaction } from "../types";
import { cn } from "../utils/cn";
import { AccountChip, PersonChip, CategoryChip, Badge, Money, TransactionTypeIcon } from "./ui";

/** "HDFC Savings" for income/expense, "HDFC Savings → SBI Savings" for transfers. */
export function useAccountLabel() {
  const { state } = useLedgerStore();
  return useCallback(
    (t: Transaction) => {
      const n = (id: string) => ledgerName(id, state.accounts, state.people, state.categories);
      if (t.type === "split") {
        const names = (side: "debit" | "credit") =>
          t.lines
            .filter((line) => line[side] > 0)
            .map((line) => n(line.ledgerId))
            .join(" + ");
        return `${names("credit")} → ${names("debit")}`;
      }
      return t.type === "transfer" ? `${n(t.accountId)} → ${n(t.toAccountId!)}` : n(t.accountId);
    },
    [state.accounts, state.people, state.categories],
  );
}

/** Shared account/person identity marks for transaction references. */
export function AccountLabel({ tx }: { tx: Transaction }) {
  const { state } = useLedgerStore();
  const side = (ids: string[]) =>
    ids.map((id, index) => {
      const account = state.accounts.find((account) => account.id === id);
      const person = state.people.find((person) => person.id === id);
      const category = state.categories.find((category) => category.id === id);
      return (
        <Fragment key={id}>
          {index > 0 ? " + " : ""}
          {account ? (
            <AccountChip
              kind={account.kind}
              account={account}
              className="mx-1 inline-flex size-4 align-middle"
            />
          ) : person ? (
            <PersonChip name={person.name} className="mx-1 inline-flex size-4 align-middle text-[9px]" />
          ) : category ? (
            <CategoryChip category={category} className="mx-1 inline-flex size-4 align-middle" />
          ) : null}
          {ledgerName(id, state.accounts, state.people, state.categories)}
        </Fragment>
      );
    });
  return (
    <>
      {tx.type === "split" ? (
        <>
          {side(tx.lines.filter((line) => line.credit > 0).map((line) => line.ledgerId))}
          {" → "}
          {side(tx.lines.filter((line) => line.debit > 0).map((line) => line.ledgerId))}
        </>
      ) : tx.type === "transfer" ? (
        <>
          {side([tx.accountId])}
          {" → "}
          {side([tx.toAccountId!])}
        </>
      ) : (
        side([tx.accountId])
      )}
    </>
  );
}

/**
 * Compact list used on Overview and the account/person activity panel.
 * Pass `perspective` to show the signed effect on one ledger instead of the raw amount.
 */
export function CompactTxList({
  txs,
  onOpen,
  perspective,
  showDate = true,
  rowClassName,
}: {
  txs: Transaction[];
  onOpen: (id: string) => void;
  perspective?: string;
  showDate?: boolean;
  rowClassName?: string;
}) {
  const { state } = useLedgerStore();
  return (
    <ul className="divide-y divide-sand-4">
      {txs.map((t) => {
        const eff = perspective ? effectOn(t, perspective) : null;
        return (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onOpen(t.id)}
              className={cn(
                "flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-sand-2 focus-visible:-outline-offset-2",
                rowClassName,
              )}
            >
              <TransactionTypeIcon type={t.type} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-sand-12">{t.description}</span>
                <span className="block truncate text-xs text-sand-11">
                  {showDate && <>{fmtDate(t.date)} · </>}
                  {t.type !== "transfer" && t.type !== "split" && (
                    <>
                      {state.categories.find((category) => category.id === t.categoryId) && (
                        <CategoryChip
                          category={state.categories.find((category) => category.id === t.categoryId)!}
                          className="mr-1 inline-flex size-4 align-middle"
                        />
                      )}
                      {`${categoryPath(t.categoryId, state.categories)} · `}
                    </>
                  )}
                  <AccountLabel tx={t} />
                </span>
              </span>
              {eff !== null ? (
                <span
                  className={cn(
                    "text-sm font-medium tabular-nums",
                    eff > 0 ? "text-jade-11" : eff < 0 ? "text-sand-12" : "text-sand-11",
                  )}
                >
                  {inr(eff, { sign: true })}
                </span>
              ) : (
                <TransactionMoney tx={t} />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function ImportBadge({ tx }: { tx: Transaction }) {
  return tx.source === "import" ? <Badge tone="sand">Imported</Badge> : null;
}

export function TransactionMoney({ tx, compact = false }: { tx: Transaction; compact?: boolean }) {
  const amounts = transactionAmounts(tx);
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap",
        compact ? "items-center gap-2" : "flex-col items-end gap-1",
      )}
    >
      <Money type={tx.type} value={tx.type === "split" ? amounts.total : tx.amount} className="text-sm" />
      {!compact && tx.type === "split" && (amounts.expense > 0 || amounts.income > 0) && (
        <span className="text-xs">
          {amounts.expense > 0 && <span className="text-red-11">{inr(amounts.expense)} expense</span>}
          {amounts.expense > 0 && amounts.income > 0 && " · "}
          {amounts.income > 0 && <span className="text-jade-11">{inr(amounts.income)} income</span>}
        </span>
      )}
    </span>
  );
}
