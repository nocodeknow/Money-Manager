import { Fragment } from "react";
import { ledgerName } from "../lib/ledger";
import { useLedgerStore } from "../store";
import type { Transaction } from "../types";
import { AccountChip, CategoryChip, PersonChip } from "./ui";

/** The other side of a ledger entry, with the same identity artwork as Transactions. */
export function CounterLedgerLabel({
  transaction,
  selectedId,
  separator = " · ",
}: {
  transaction: Transaction;
  selectedId: string;
  separator?: string;
}) {
  const { state } = useLedgerStore();
  const ids = [
    ...new Set(transaction.lines.filter((line) => line.ledgerId !== selectedId).map((line) => line.ledgerId)),
  ];
  if (!ids.length) return <>—</>;
  return (
    <>
      {ids.map((id, index) => {
        const account = state.accounts.find((record) => record.id === id);
        const person = state.people.find((record) => record.id === id);
        const category = state.categories.find((record) => record.id === id);
        return (
          <Fragment key={id}>
            {index > 0 && separator}
            <span className="inline-flex max-w-full items-center gap-1 align-middle">
              {account ? (
                <AccountChip
                  account={account}
                  kind={account.kind}
                  className="size-[18px] [&>img]:size-full [&>svg]:size-[18px]"
                />
              ) : person ? (
                <PersonChip name={person.name} className="size-4 text-[9px]" />
              ) : category ? (
                <CategoryChip category={category} className="size-6" />
              ) : null}
              <span className="truncate">
                {ledgerName(id, state.accounts, state.people, state.categories)}
              </span>
            </span>
          </Fragment>
        );
      })}
    </>
  );
}
