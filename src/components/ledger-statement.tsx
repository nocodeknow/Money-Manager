import { BookOpen } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { accountLedger, accountLedgerPreview } from "../lib/account-ledger";
import { fmtDate, inr, todayIST } from "../lib/format";
import { ledgerName } from "../lib/ledger";
import { useLedgerStore } from "../store";
import type { Account, Person } from "../types";
import { cn } from "../utils/cn";
import { EmptyState, typeMeta } from "./ui";
import { LedgerTable } from "./ui/ledger-table";
import { CounterLedgerLabel } from "./counter-ledger-label";

/** Account/person statement with a dated opening balance and a preview sized to available space. */
export function LedgerStatement({
  ledger,
  isPerson,
  onOpen,
  preview = false,
  availableHeight,
}: {
  ledger: Account | Person;
  isPerson: boolean;
  onOpen: (id: string) => void;
  preview?: boolean;
  availableHeight?: number;
}) {
  const { state } = useLedgerStore();
  const chromeRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(8);
  const [headerSpace, setHeaderSpace] = useState(0);
  const today = todayIST();
  const statement = useMemo(() => {
    if (preview) return accountLedgerPreview(ledger, state.transactions, today, limit);
    const full = accountLedger(ledger, state.transactions, today);
    return { ...full, openingDate: ledger.openedOn, totalEntries: full.entries.length };
  }, [ledger, state.transactions, preview, limit, today]);
  const entries = statement.entries;
  useLayoutEffect(() => {
    const chrome = chromeRef.current;
    const table = tableRef.current;
    if (!chrome || !table || !preview) return;
    const measure = () => {
      const rowHeights = [...table.querySelectorAll("tbody tr")].map(
        (row) => row.getBoundingClientRect().height,
      );
      const rowHeight = Math.max(0, ...rowHeights);
      if (availableHeight === undefined || !rowHeight) {
        setLimit(8);
        setHeaderSpace(0);
        return;
      }
      // Exclude the spacer so observing its resize doesn't feed back into the budget.
      const chromeHeight =
        chrome.getBoundingClientRect().height - parseFloat(getComputedStyle(chrome).paddingBottom);
      const tableChrome =
        table.getBoundingClientRect().height - rowHeights.reduce((sum, height) => sum + height, 0);
      const budget = Math.max(0, availableHeight - chromeHeight - tableChrome - 1);
      const nextLimit = Math.max(1, Math.floor(budget / rowHeight));
      setLimit(nextLimit);
      // Put the fractional-row remainder above the table, never inside the last row.
      setHeaderSpace(statement.totalEntries > nextLimit ? Math.max(0, budget - nextLimit * rowHeight) : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(chrome);
    observer.observe(table);
    return () => observer.disconnect();
  }, [availableHeight, preview, ledger.id, statement.totalEntries]);
  const displayedEntries = preview ? [...entries].reverse() : entries;
  const rows = displayedEntries.map(({ transaction, debit, credit, balance }) => {
    const meta = typeMeta[transaction.type];
    const Icon = meta.icon;
    const change = debit - credit;
    const names = [
      ...new Set(
        transaction.lines
          .filter((line) => line.ledgerId !== ledger.id)
          .map((line) => ledgerName(line.ledgerId, state.accounts, state.people, state.categories)),
      ),
    ];
    return {
      id: transaction.id,
      date: transaction.date,
      description: transaction.description,
      detail: names,
      detailContent: <CounterLedgerLabel transaction={transaction} selectedId={ledger.id} separator=" + " />,
      balance,
      amount: (
        <span
          className={cn("inline-flex items-center justify-end gap-2 font-medium tabular-nums", meta.text)}
          title={`${meta.label} · ${change > 0 ? "Balance increases" : change < 0 ? "Balance decreases" : "Balance unchanged"}`}
        >
          <Icon className="size-4 shrink-0" aria-hidden />
          <span className="sr-only">{meta.label}: </span>
          {inr(Math.abs(change))}
          <span className="sr-only">
            {change > 0 ? ", balance increases" : change < 0 ? ", balance decreases" : ", balance unchanged"}
          </span>
        </span>
      ),
    };
  });

  return (
    <>
      <div ref={chromeRef} style={preview ? { paddingBottom: headerSpace } : undefined}>
        {!preview && (
          <dl className="grid grid-cols-3 gap-3 px-5 py-4">
            <div>
              <dt className="min-h-8 text-xs text-sand-11">
                Opening balance <span className="block">as on {fmtDate(statement.openingDate)}</span>
              </dt>
              <dd className="mt-1 text-base font-semibold text-sand-12 tabular-nums">
                {inr(statement.openingBalance)}
              </dd>
            </div>
            <div>
              <dt className="min-h-8 text-xs text-sand-11">Current balance</dt>
              <dd
                className={cn(
                  "mt-1 text-base font-semibold tabular-nums",
                  statement.closingBalance < 0 ? "text-red-11" : "text-teal-11",
                )}
              >
                {inr(statement.closingBalance)}
              </dd>
            </div>
            <div>
              <dt className="min-h-8 text-xs text-sand-11">Entries</dt>
              <dd className="mt-1 text-base font-semibold text-sand-12 tabular-nums">
                {statement.totalEntries}
              </dd>
            </div>
          </dl>
        )}
        {isPerson && (
          <p className="border-t border-sand-4 px-5 py-3 text-sm text-sand-11">
            {statement.closingBalance > 0
              ? `${ledger.name} owes you ${inr(statement.closingBalance)}.`
              : statement.closingBalance < 0
                ? `You owe ${ledger.name} ${inr(Math.abs(statement.closingBalance))}.`
                : `You and ${ledger.name} are settled up.`}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sand-5 px-5 py-3">
          <h3 className="text-sm font-semibold text-sand-12">
            {preview ? "Recent ledger entries" : "Ledger entries"}
          </h3>
          <p className="text-xs text-sand-11">
            {preview
              ? `Latest ${entries.length} of ${statement.totalEntries} · Newest first`
              : "Oldest first"}
          </p>
        </div>
      </div>
      <div ref={tableRef}>
        <LedgerTable name={ledger.name} rows={rows} onOpen={onOpen} />
      </div>
      {entries.length === 0 && <EmptyState icon={BookOpen} title="No ledger entries yet" />}
    </>
  );
}
