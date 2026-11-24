import { Plus } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { useIsCompactViewport } from "../../hooks/use-media-query";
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
  const isCompact = useIsCompactViewport();
  if (isCompact) {
    return (
      <ul aria-label={`${name} ledger`} className="divide-y divide-sand-4">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              onClick={() => onOpen(row.id)}
              className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors active:bg-sand-3"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-sand-12">
                  {row.detailContent ?? (row.detail.length ? row.detail.join(" + ") : "—")}
                </span>
                <span className="shrink-0 text-right text-sm font-semibold whitespace-nowrap">
                  {row.amount}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-xs text-sand-11">
                <span className="min-w-0 truncate">
                  {fmtDate(row.date)}
                  {row.description.trim() ? ` · ${row.description}` : ""}
                </span>
                <span
                  className={cn(
                    "shrink-0 font-medium whitespace-nowrap tabular-nums",
                    row.balance < 0 ? "text-red-11" : "text-sand-11",
                  )}
                >
                  Bal {inr(row.balance)}
                </span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    );
  }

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
            <tr
              key={row.id}
              onClick={() => onOpen(row.id)}
              className="h-12 cursor-pointer transition-colors hover:bg-sand-3/60"
            >
              <td className="px-4 py-3 whitespace-nowrap text-sand-11">{fmtDate(row.date)}</td>
              <td className="px-4 py-3">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpen(row.id);
                  }}
                  title={`${row.detail.join(" + ")}${row.description.trim() ? ` ${row.description}` : ""}`}
                  className="block h-6 max-w-full truncate rounded text-left leading-6 font-medium text-sand-12 hover:text-teal-11 focus-visible:outline-2 focus-visible:outline-teal-9"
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
