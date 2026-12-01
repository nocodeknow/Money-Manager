import { selectableCategories } from "../../shared/categories";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2 } from "lucide-react";
import type { RefObject } from "react";
import { inr } from "../lib/format";
import { isBalanced, ledgerKind, ledgerName, categoryPath } from "../lib/ledger";
import type { Account, Category, JournalLine, Person } from "../types";
import { AccountChip, PersonChip, CategoryChip, Badge } from "./ui";
import { Combobox } from "./ui/combobox";

/** Active leaf categories, plus references retained when editing historical entries. */
export function CategorySelect({
  id,
  kind,
  categories,
  value,
  onChange,
  invalid,
  describedBy,
  innerRef,
  preservedIds = new Set<string>(),
}: {
  id: string;
  kind: "expense" | "income";
  categories: Category[];
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  describedBy?: string;
  innerRef?: RefObject<HTMLButtonElement | null>;
  preservedIds?: ReadonlySet<string>;
}) {
  return (
    <Combobox
      id={id}
      label="Category"
      options={selectableCategories(categories, kind, preservedIds).map((category) => ({
        value: category.id,
        label: categoryPath(category.id, categories),
        leading: <CategoryChip category={category} className="size-5 rounded" />,
      }))}
      value={value}
      onChange={onChange}
      invalid={invalid}
      describedBy={describedBy}
      triggerRef={innerRef}
      placeholder="Select a category…"
    />
  );
}

export function AccountSelect({
  id,
  label = "Account",
  accounts,
  people,
  value,
  onChange,
  exclude,
  preservedIds = new Set<string>(),
  includePeople,
  inline,
  placeholder = "Select an account…",
  invalid,
  describedBy,
}: {
  id: string;
  label?: string;
  accounts: Account[];
  people: Person[];
  value: string;
  onChange: (v: string) => void;
  exclude?: string;
  preservedIds?: ReadonlySet<string>;
  includePeople?: boolean;
  inline?: boolean;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <Combobox
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      inline={inline}
      placeholder={placeholder}
      invalid={invalid}
      describedBy={describedBy}
      options={[
        ...accounts
          .filter((a) => a.id !== exclude && (!a.archived || preservedIds.has(a.id)))
          .map((a) => ({
            value: a.id,
            label: a.name,
            group: "Your accounts",
            leading: <AccountChip kind={a.kind} account={a} className="size-5 rounded" />,
          })),
        ...(includePeople
          ? people
              .filter((p) => p.id !== exclude && (!p.archived || preservedIds.has(p.id)))
              .map((p) => ({
                value: p.id,
                label: p.name,
                group: "People",
                leading: <PersonChip person={p} className="size-5 text-[10px]" />,
              }))
          : []),
      ]}
    />
  );
}

/** "owes you ₹x" / "you owe ₹x" / "settled", always derived from the balance sign. */
export function BalanceTag({ balance, className }: { balance: number; className?: string }) {
  if (Math.abs(balance) < 0.005)
    return (
      <Badge tone="sand" className={className}>
        Settled
      </Badge>
    );
  return balance > 0 ? (
    <Badge tone="jade" icon={ArrowDownLeft} className={className}>
      Owes you
    </Badge>
  ) : (
    <Badge tone="red" icon={ArrowUpRight} className={className}>
      You owe
    </Badge>
  );
}

const kindLabel = {
  asset: "Account",
  person: "Person",
  expense: "Expense category",
  income: "Income category",
} as const;

export function JournalTable({
  lines,
  accounts,
  people,
  categories,
}: {
  lines: JournalLine[];
  accounts: Account[];
  people: Person[];
  categories: Category[];
}) {
  const debit = lines.reduce((s, l) => s + l.debit, 0);
  const credit = lines.reduce((s, l) => s + l.credit, 0);
  const sorted = [...lines].sort((a, b) => (b.debit > 0 ? 1 : 0) - (a.debit > 0 ? 1 : 0));
  return (
    <div className="overflow-hidden rounded-lg border border-sand-6">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-sand-2 text-xs tracking-wide text-sand-11 uppercase">
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Ledger account
            </th>
            <th scope="col" className="w-28 px-3 py-2 text-right font-medium">
              Debit
            </th>
            <th scope="col" className="w-28 px-3 py-2 text-right font-medium">
              Credit
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sand-5">
          {sorted.map((l, i) => (
            <tr key={i}>
              <td className={`px-3 py-2.5 ${l.credit > 0 ? "pl-8" : ""}`}>
                <span className="inline-flex items-center gap-2 font-medium text-sand-12">
                  {accounts.find((account) => account.id === l.ledgerId) ? (
                    <AccountChip
                      kind={accounts.find((account) => account.id === l.ledgerId)!.kind}
                      account={accounts.find((account) => account.id === l.ledgerId)!}
                      className="size-6"
                    />
                  ) : people.find((person) => person.id === l.ledgerId) ? (
                    <PersonChip
                      person={people.find((person) => person.id === l.ledgerId)!}
                      className="size-6"
                    />
                  ) : categories.find((category) => category.id === l.ledgerId) ? (
                    <CategoryChip
                      category={categories.find((category) => category.id === l.ledgerId)!}
                      className="size-6"
                    />
                  ) : null}
                  <span>{ledgerName(l.ledgerId, accounts, people, categories)}</span>
                </span>
                <span className="ml-2 text-xs text-sand-11">{kindLabel[ledgerKind(l.ledgerId)]}</span>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-sand-12">
                {l.debit > 0 ? inr(l.debit, { paise: true }) : ""}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-sand-12">
                {l.credit > 0 ? inr(l.credit, { paise: true }) : ""}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-sand-6 bg-sand-2">
            <td className="px-3 py-2 text-xs font-medium text-sand-11">
              <span className="inline-flex items-center gap-1.5">
                {isBalanced(lines) && <CheckCircle2 className="size-3.5 text-jade-11" aria-hidden />}
                {isBalanced(lines) ? "Balanced — debits equal credits" : "Unbalanced"}
              </span>
            </td>
            <td className="px-3 py-2 text-right text-sm font-semibold tabular-nums text-sand-12">
              {inr(debit, { paise: true })}
            </td>
            <td className="px-3 py-2 text-right text-sm font-semibold tabular-nums text-sand-12">
              {inr(credit, { paise: true })}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
