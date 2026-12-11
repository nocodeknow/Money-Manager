import { Search, SearchX } from "lucide-react";
import { Fragment, useState } from "react";
import type { PortalStatement } from "../../shared/portal";
import { compareIds } from "../../shared/snapshot";
import { fmtDate, inr, statementDate, todayIST } from "../lib/format";
import { ledgerDatePresets, ledgerDateRange } from "../lib/ledger-date-range";
import { cn } from "../utils/cn";
import { Button, Card, EmptyState, Input, Th } from "./ui";
import { variants } from "./ui/button-variants";

/** The ledger module's person perspective, using only the client's permitted statement. */
export function ClientLedgerStatement({ statement }: { statement: PortalStatement }) {
  const [q, setQ] = useState("");
  const [period, setPeriod] = useState("30");
  const [startDate, setStartDate] = useState("");
  const [limit, setLimit] = useState(25);
  const today = todayIST();
  const [from, to] = ledgerDateRange(period, startDate, today, today);
  const opening = from
    ? (statement.entries.filter((e) => e.date < from).at(-1)?.balance ?? statement.openingBalance)
    : statement.openingBalance;
  const term = q.trim().toLowerCase();
  const rows = statement.entries
    .filter(
      (e) =>
        (!from || e.date >= from) &&
        (!to || e.date <= to) &&
        (!term || `${e.description} ${Math.abs(e.credit - e.debit)}`.toLowerCase().includes(term)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || compareIds(a.id, b.id));
  const active = !!q || period !== "all";
  return (
    <Card className="client-ledger">
      <div className="client-ledger-toolbar space-y-2 border-b border-sand-5 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 basis-full sm:basis-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sand-10"
              aria-hidden
            />
            <Input
              type="search"
              aria-label="Search transactions"
              placeholder="Search description or amount"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(25);
              }}
              className="pl-9 text-sm"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {ledgerDatePresets
            .filter((preset) => preset.value !== "7")
            .map((preset) =>
              preset.value === "custom" ? (
                <label
                  key={preset.value}
                  className={cn(
                    "relative inline-flex h-9 cursor-pointer items-center rounded-[var(--control-radius)] px-3 text-[13px] font-medium motion-interactive focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal-9",
                    variants[period === "custom" ? "primary" : "secondary"],
                  )}
                >
                  {period === "custom" && startDate ? fmtDate(startDate) : "Custom"}
                  <Input
                    type="date"
                    aria-label="Start date"
                    title="Show entries from this date through today"
                    inputMode="none"
                    max={today}
                    value={startDate}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    onClick={(event) => {
                      // Native activation remains available when showPicker is unsupported.
                      try {
                        event.currentTarget.showPicker?.();
                      } catch {
                        // Some browsers only allow their default date input activation.
                      }
                    }}
                    onChange={(event) => {
                      const date = event.target.value;
                      if (!date || date > today) return;
                      setStartDate(date);
                      setPeriod("custom");
                      setLimit(25);
                    }}
                  />
                </label>
              ) : (
                <Button
                  key={preset.value}
                  size="sm"
                  variant={period === preset.value ? "primary" : "secondary"}
                  aria-pressed={period === preset.value}
                  onClick={() => {
                    setPeriod(preset.value);
                    setLimit(25);
                  }}
                >
                  {preset.value === "all" ? "All" : preset.label}
                </Button>
              ),
            )}
        </div>
      </div>
      <>
        <div className="relative max-w-full overflow-x-auto scroll-thin">
          <table className="w-full table-fixed text-sm sm:min-w-[640px]">
            <caption className="sr-only">
              Client statement. Negative balances are amounts you owe; positive balances are amounts owed to
              you.
            </caption>
            <colgroup>
              <col />
              <col className="w-[76px] sm:w-32" />
              <col className="w-[86px] sm:w-40" />
            </colgroup>
            <thead>
              <tr>
                <Th>Description</Th>
                <Th align="right">Amount</Th>
                <Th align="right">
                  <span className="sm:hidden">Balance</span>
                  <span className="hidden sm:inline">Running balance</span>
                </Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-4">
              <tr className="bg-sand-2">
                <th
                  scope="rowgroup"
                  colSpan={3}
                  className="px-4 py-2 text-left text-xs font-semibold text-sand-11"
                >
                  <time dateTime={from || statement.openedOn}>
                    {statementDate(from || statement.openedOn)}
                  </time>
                </th>
              </tr>
              <tr className="hover:bg-sand-2" aria-label="Ledger opening balance">
                <td className="max-w-[20rem] px-4 py-3 text-sand-11" data-label="Description">
                  <span className="block truncate" title="Opening balance">
                    Opening balance
                  </span>
                </td>
                <td className="px-4 py-3 text-right text-sand-11" data-label="Amount">
                  —
                </td>
                <td
                  className="px-4 py-3 text-right font-medium whitespace-nowrap text-sand-12 tabular-nums"
                  title={opening > 0 ? "You owe" : opening < 0 ? "You are owed" : "Settled up"}
                  data-label="Running balance"
                >
                  {inr(-opening, { paise: false })}
                </td>
              </tr>
              {rows.slice(0, limit).map((entry, index) => {
                const amount = entry.credit - entry.debit;
                return (
                  <Fragment key={`${entry.id}-${index}`}>
                    {(index === 0 ? from || statement.openedOn : rows[index - 1].date) !== entry.date && (
                      <tr className="bg-sand-2">
                        <th
                          scope="rowgroup"
                          colSpan={3}
                          className="px-4 py-2 text-left text-xs font-semibold text-sand-11"
                        >
                          <time dateTime={entry.date}>{statementDate(entry.date)}</time>
                        </th>
                      </tr>
                    )}
                    <tr className="hover:bg-sand-2">
                      <td className="max-w-[20rem] px-4 py-3 text-sand-11" data-label="Description">
                        <span className="block truncate" title={entry.description}>
                          {entry.description.trim() || "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right" data-label="Amount">
                        <span
                          className={cn(
                            "font-medium whitespace-nowrap tabular-nums",
                            amount > 0 ? "text-jade-11" : amount < 0 ? "text-red-11" : "text-sand-11",
                          )}
                          title={
                            amount > 0
                              ? "Increases your balance"
                              : amount < 0
                                ? "Reduces your balance"
                                : "Balance unchanged"
                          }
                        >
                          <span className="sr-only">
                            {amount > 0 ? "Increase: " : amount < 0 ? "Decrease: " : "Unchanged: "}
                          </span>
                          {inr(Math.abs(amount), { paise: false })}
                        </span>
                      </td>
                      <td
                        data-label="Running balance"
                        className="px-4 py-3 text-right font-medium whitespace-nowrap text-sand-12 tabular-nums"
                        title={
                          entry.balance > 0 ? "You owe" : entry.balance < 0 ? "You are owed" : "Settled up"
                        }
                      >
                        {inr(-entry.balance, { paise: false })}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && (
          <EmptyState
            icon={SearchX}
            title={statement.entries.length ? "No transactions match these filters" : "No ledger entries yet"}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-sand-5 bg-sand-2 px-5 py-3 text-[13px] text-sand-11">
          <span>
            Showing {Math.min(limit, rows.length)} of {rows.length}
            {active ? " matching" : ""}
          </span>
          {rows.length > limit && (
            <Button size="sm" onClick={() => setLimit((value) => value + 25)}>
              Show {Math.min(25, rows.length - limit)} more
            </Button>
          )}
        </div>
      </>
    </Card>
  );
}
