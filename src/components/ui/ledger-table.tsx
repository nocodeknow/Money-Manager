import { Plus } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { fmtDate, inr } from "../../lib/format";
import { cn } from "../../utils/cn";
import { Th } from "./layout";

export interface LedgerTableRow {
  id: string;
  date: string;
  description: string;
  detail: string[];
  detailContent?: ReactNode;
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
    <div className="relative max-w-full scroll-thin overflow-x-auto">
      <table className="w-full min-w-[480px] table-fixed text-sm">
        <caption className="sr-only">{name} ledger</caption>
        <thead>
          <tr>
            <Th className="w-24">Date</Th>
            <Th>Category / account</Th>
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
            <tr key={row.id} onClick={() => onOpen(row.id)} className="h-12 cursor-pointer hover:bg-sand-2">
              <td className="px-4 py-3 whitespace-nowrap text-sand-11">{fmtDate(row.date)}</td>
              <td className="px-4 py-3">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpen(row.id);
                  }}
                  title={`${row.detail.join(" + ")}${row.description.trim() ? ` ${row.description}` : ""}`}
                  className="block h-6 max-w-full truncate text-left leading-6 font-medium text-sand-12 hover:text-teal-11"
                >
                  {row.detailContent ??
                    (row.detail.length
                      ? row.detail.map((name, index) => (
                          <Fragment key={name}>
                            {index > 0 && (
                              <>
                                <Plus
                                  className="mx-1.5 inline size-3 align-middle text-sand-11"
                                  aria-hidden
                                />
                                <span className="sr-only"> + </span>
                              </>
                            )}
                            {name}
                          </Fragment>
                        ))
                      : "—")}
                  {row.description.trim() && (
                    <span className="ml-1.5 text-xs font-normal text-sand-11"> {row.description}</span>
                  )}
                </button>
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
