import type { ReactNode } from "react";
import { fmtDate, inr } from "../../lib/format";
import { cn } from "../../utils/cn";
import { Th } from "./layout";

export interface LedgerTableRow {
  id: string;
  date: string;
  description: string;
  detail: string;
  amount: ReactNode;
  balance: number;
}

/** Compact statement table for the Accounts & people preview. */
export function LedgerTable({
  name,
  rows,
  onOpen,
}: {
  name: string;
  rows: LedgerTableRow[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[480px] table-fixed text-sm">
        <caption className="sr-only">{name} ledger</caption>
        <thead>
          <tr>
            <Th className="w-24">Date</Th>
            <Th>Description</Th>
            <Th align="right" className="w-24">
              Amount
            </Th>
            <Th align="right" className="w-36">
              Running balance
            </Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sand-4">
          {rows.map((row) => (
            <tr key={row.id} className="hover:bg-sand-2">
              <td className="px-4 py-3 whitespace-nowrap text-sand-11">{fmtDate(row.date)}</td>
              <td className="px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpen(row.id)}
                    title={row.description}
                    className="min-w-0 truncate text-left font-medium text-sand-12 hover:text-teal-11 hover:underline"
                  >
                    {row.description}
                  </button>
                  {row.detail && (
                    <>
                      <span className="shrink-0 text-sand-8" aria-hidden>
                        ·
                      </span>
                      <span className="min-w-0 truncate text-xs text-sand-11" title={row.detail}>
                        {row.detail}
                      </span>
                    </>
                  )}
                </div>
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap">{row.amount}</td>
              <td
                className={cn(
                  "px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums",
                  row.balance < 0 ? "text-red-11" : "text-sand-12",
                )}
              >
                {inr(row.balance)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
