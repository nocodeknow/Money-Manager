import { Fragment, memo, useCallback } from "react";
import { fmtDate, inr } from "../lib/format";
import { categoryPath, effectOn, ledgerName, transactionAmounts } from "../lib/ledger";
import { useIsCompactViewport } from "../hooks/use-media-query";
import { useLedgerStore } from "../store";
import type { Transaction } from "../types";
import { cn } from "../utils/cn";
import { AccountChip, PersonChip, CategoryChip, Badge, Money, TypeBadge, Th } from "./ui";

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
export const AccountLabel = memo(function AccountLabel({
  tx,
  transactionIcons = false,
}: {
  tx: Transaction;
  transactionIcons?: boolean;
}) {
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
              className={cn(
                "mx-1 inline-flex align-middle",
                transactionIcons ? "size-[18px] [&>img]:size-full [&>svg]:size-[18px]" : "size-4",
              )}
            />
          ) : person ? (
            <PersonChip name={person.name} className="mx-1 inline-flex size-4 align-middle text-[9px]" />
          ) : category ? (
            <CategoryChip
              category={category}
              className={cn("mx-1 inline-flex align-middle", transactionIcons ? "size-6" : "size-5")}
            />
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
});

/**
 * Compact list used on Overview and the account/person activity panel.
 * Pass `perspective` to show the signed effect on one ledger instead of the raw amount.
 */
export function CompactTxList({
  txs,
  onOpen,
  perspective,
  showDate = true,
  showSplitBreakdown = true,
  rowClassName,
}: {
  txs: Transaction[];
  onOpen: (id: string) => void;
  perspective?: string;
  showDate?: boolean;
  showSplitBreakdown?: boolean;
  rowClassName?: string;
}) {
  const { state } = useLedgerStore();
  const label = useAccountLabel();
  const isCompact = useIsCompactViewport();
  if (isCompact) {
    return (
      <ul aria-label="Recent transactions" className="divide-y divide-sand-4">
        {txs.map((t) => {
          const eff = perspective ? effectOn(t, perspective) : null;
          const category = state.categories.find((c) => c.id === t.categoryId);
          return (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onOpen(t.id)}
                className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors active:bg-sand-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium text-sand-12">
                    {t.type !== "transfer" && t.type !== "split" && category && (
                      <CategoryChip category={category} className="size-5 shrink-0" />
                    )}
                    <span className="truncate">
                      {t.type !== "transfer" && t.type !== "split" ? (
                        (category?.name ?? categoryPath(t.categoryId, state.categories))
                      ) : (
                        <AccountLabel tx={t} transactionIcons />
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {eff !== null ? (
                      <span
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          eff > 0 ? "text-jade-11" : eff < 0 ? "text-sand-12" : "text-sand-11",
                        )}
                      >
                        {inr(eff, { sign: true })}
                      </span>
                    ) : (
                      <TransactionMoney tx={t} compact={!showSplitBreakdown} />
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-sand-11">
                  <span className="min-w-0 truncate">
                    {showDate && `${fmtDate(t.date)}`}
                    {t.type !== "transfer" && t.type !== "split" && ` · ${label(t)}`}
                    {t.description.trim() ? ` · ${t.description}` : ""}
                  </span>
                  <TypeBadge type={t.type} />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <div className="relative max-w-full scroll-thin overflow-x-auto">
      <table className="w-full min-w-[600px] table-fixed text-sm">
        <caption className="sr-only">Recent transactions</caption>
        <thead>
          <tr>
            {showDate && <Th className="w-28">Date</Th>}
            <Th className="px-3">Category / account</Th>
            <Th className="w-28 px-3">Type</Th>
            <Th align="right" className="w-36">
              Amount
            </Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sand-4">
          {txs.map((t) => {
            const eff = perspective ? effectOn(t, perspective) : null;
            return (
              <tr
                key={t.id}
                onClick={() => onOpen(t.id)}
                className={cn("cursor-pointer transition-colors hover:bg-sand-2", rowClassName)}
              >
                {showDate && (
                  <td className="px-4 py-1.5 align-middle whitespace-nowrap text-sm text-sand-11 tabular-nums">
                    {fmtDate(t.date)}
                  </td>
                )}
                <td className="px-3 py-1.5 align-middle">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(t.id);
                    }}
                    aria-label={`${t.type !== "transfer" && t.type !== "split" ? `${categoryPath(t.categoryId, state.categories)} · ` : ""}${label(t)}${t.description.trim() ? ` ${t.description}` : ""}`}
                    className="block w-full text-left text-sm leading-5 font-medium text-sand-12 hover:text-teal-11"
                  >
                    <span className="block min-w-0 truncate">
                      {t.type !== "transfer" && t.type !== "split" && (
                        <>
                          {state.categories.find((category) => category.id === t.categoryId) && (
                            <CategoryChip
                              category={state.categories.find((category) => category.id === t.categoryId)!}
                              className="mr-1 inline-flex size-6 align-middle"
                            />
                          )}
                          {`${categoryPath(t.categoryId, state.categories)} · `}
                        </>
                      )}
                      <AccountLabel tx={t} transactionIcons />
                      {t.description.trim() && (
                        <span className="ml-2 text-sm font-normal text-sand-11"> {t.description}</span>
                      )}
                    </span>
                  </button>
                </td>
                <td className="px-3 py-1.5 align-middle">
                  <TypeBadge type={t.type} />
                </td>
                <td className="px-4 py-1.5 text-right align-middle whitespace-nowrap tabular-nums">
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
                    <TransactionMoney tx={t} compact={!showSplitBreakdown} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
