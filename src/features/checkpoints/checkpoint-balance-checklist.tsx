import { useMemo, useState } from "react";
import { AccountChip, PersonChip } from "../../components/ui";
import { fmtDate, inr } from "../../lib/format";
import { balancesAsOf } from "../../lib/ledger";
import { useLedgerStore, type AppState } from "../../store";
import type { Account, Person } from "../../types";
import { cn } from "../../utils/cn";

export function CheckpointBalanceChecklist({
  date,
  disabled,
  onChange,
}: {
  date: string;
  disabled: boolean;
  onChange: () => void;
}) {
  const { state } = useLedgerStore();
  const [review, setReview] = useState<{ snapshot: AppState; checked: Set<string> } | null>(null);
  const balances = useMemo(
    () => balancesAsOf(state.accounts, state.people, state.transactions, date),
    [state.accounts, state.people, state.transactions, date],
  );
  const eligible = (ledger: Account | Person) =>
    ledger.openedOn <= date && (!ledger.archived || balances.get(ledger.id) !== 0);
  const accounts = state.accounts.filter(eligible);
  const people = state.people.filter(eligible);
  const checked = review?.snapshot === state ? review.checked : new Set<string>();
  const total = accounts.length + people.length;
  const row = (ledger: Account | Person) => {
    const balance = balances.get(ledger.id) ?? 0;
    const person = !("kind" in ledger);
    return (
      <li key={ledger.id}>
        <label
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm motion-interactive",
            disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer hover:bg-sand-2",
            checked.has(ledger.id) && "bg-teal-2",
          )}
        >
          <input
            type="checkbox"
            aria-label={`Check ${ledger.name} balance`}
            checked={checked.has(ledger.id)}
            disabled={disabled}
            className="size-4 shrink-0 accent-teal-9"
            onChange={(event) => {
              const next = new Set(checked);
              if (event.target.checked) next.add(ledger.id);
              else next.delete(ledger.id);
              setReview({ snapshot: state, checked: next });
              onChange();
            }}
          />
          {"kind" in ledger ? (
            <AccountChip kind={ledger.kind} account={ledger} className="size-8" />
          ) : (
            <PersonChip name={ledger.name} balance={balance} className="size-8" />
          )}
          <span className="min-w-0 flex-1 break-words font-medium text-sand-12">
            {ledger.name}
            {ledger.archived && <span className="ml-2 text-xs font-normal text-sand-11">Archived</span>}
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-medium tabular-nums text-sand-12">
              {inr(person ? Math.abs(balance) : balance)}
            </span>
            {person && (
              <span className={cn("block text-xs", balance < 0 ? "text-red-11" : "text-sand-11")}>
                {balance > 0 ? "Owed to you" : balance < 0 ? "You owe" : "Settled up"}
              </span>
            )}
          </span>
        </label>
      </li>
    );
  };

  return (
    <section aria-label="Balance checklist" className="rounded-lg border border-sand-5">
      <div className="flex items-center justify-between gap-4 border-b border-sand-5 px-3 py-3">
        <h3 className="text-sm font-medium text-sand-12">Balances on {fmtDate(date)}</h3>
        <span className="text-sm tabular-nums text-sand-11" aria-live="polite" aria-atomic="true">
          {checked.size} of {total} checked
        </span>
      </div>
      {total ? (
        <div className="grid grid-cols-2 divide-x divide-sand-5">
          <div className="min-w-0 p-2">
            <h4 className="px-3 py-2 text-xs font-medium text-sand-11">Accounts</h4>
            {accounts.length ? (
              <ul>{accounts.map(row)}</ul>
            ) : (
              <p className="px-3 py-2 text-sm text-sand-11">No accounts on this date.</p>
            )}
          </div>
          <div className="min-w-0 p-2">
            <h4 className="px-3 py-2 text-xs font-medium text-sand-11">People</h4>
            {people.length ? (
              <ul>{people.map(row)}</ul>
            ) : (
              <p className="px-3 py-2 text-sm text-sand-11">No people on this date.</p>
            )}
          </div>
        </div>
      ) : (
        <p className="px-3 py-4 text-sm text-sand-11">No accounts or people on this date.</p>
      )}
    </section>
  );
}
