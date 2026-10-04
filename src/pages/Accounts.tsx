import { ArrowRight, Info, Plus, UserPlus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BalanceTag } from "../components/shared";
import { LedgerStatement } from "../components/ledger-statement";
import {
  AccountChip,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  accountKindLabel,
} from "../components/ui";
import { TODAY, inr } from "../lib/format";
import { accountDetail } from "../lib/account-detail";
import { balancesAsOf, netWorthAsOf } from "../lib/ledger";
import { usePageSearch } from "../navigation";
import { useLedgerStore } from "../store";
import { useUI } from "../ui-context";
import { cn } from "../utils/cn";

export default function Accounts() {
  const { params, patch } = usePageSearch();
  const { state } = useLedgerStore();
  const { navigate, openTx, openAddLedger } = useUI();
  const { accounts, people, transactions } = state;
  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const activePeople = useMemo(() => people.filter((person) => !person.archived), [people]);
  const selected =
    activeAccounts.find((account) => account.id === params.selected)?.id ??
    activePeople.find((person) => person.id === params.selected)?.id ??
    activeAccounts[0]?.id ??
    activePeople[0]?.id ??
    "";
  const setSelected = (selected: string) => patch({ selected });

  const balances = useMemo(
    () => balancesAsOf(accounts, people, transactions, TODAY),
    [accounts, people, transactions],
  );
  const nw = useMemo(
    () => netWorthAsOf(accounts, people, transactions, TODAY),
    [accounts, people, transactions],
  );

  const account = activeAccounts.find((a) => a.id === selected);
  const person = activePeople.find((p) => p.id === selected);
  const sortedPeople = [...activePeople].sort(
    (a, b) => Math.abs(balances.get(b.id) ?? 0) - Math.abs(balances.get(a.id) ?? 0),
  );
  const listRef = useRef<HTMLDivElement>(null);
  const previewHeaderRef = useRef<HTMLDivElement>(null);
  const [previewHeight, setPreviewHeight] = useState<number>();
  useLayoutEffect(() => {
    const list = listRef.current;
    const header = previewHeaderRef.current;
    if (!list || !header) return;
    const desktop = window.matchMedia?.("(min-width: 1280px)");
    if (!desktop) return;
    const measure = () =>
      setPreviewHeight(
        desktop.matches
          ? Math.max(0, list.getBoundingClientRect().height - header.getBoundingClientRect().height - 2)
          : undefined,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    observer.observe(header);
    desktop.addEventListener("change", measure);
    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", measure);
    };
  }, [selected]);

  return (
    <>
      <PageHeader title="Accounts & people" />

      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Summary label="Accounts & cash" value={inr(nw.accounts)} cls="text-sand-12" />
        <Summary label="Owed to you" value={`+${inr(nw.receivables)}`} cls="text-jade-11" sub="Receivables" />
        <Summary label="You owe" value={`\u2212${inr(nw.payables)}`} cls="text-red-11" sub="Payables" />
        <Card className="border-teal-6 bg-teal-2 p-4">
          <p className="text-[13px] font-medium text-teal-12">Net worth</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-teal-12 tabular-nums">
            {inr(nw.net)}
          </p>
          <p className="mt-1 text-xs text-teal-12/80">accounts + owed to you − you owe</p>
        </Card>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div ref={listRef} className="space-y-5">
          <Card>
            <CardHeader
              title="Accounts"
              action={
                <Button size="sm" icon={Plus} onClick={() => openAddLedger("account")}>
                  Add account
                </Button>
              }
            />
            <ul className="divide-y divide-sand-4 pb-2" role="list">
              {activeAccounts.map((a) => (
                <li key={a.id}>
                  <SelectRow active={selected === a.id} onClick={() => setSelected(a.id)}>
                    <AccountChip kind={a.kind} account={a} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-sand-12">{a.name}</span>
                      <span className="block truncate text-xs text-sand-11">
                        {accountKindLabel[a.kind]}
                        {accountDetail(a.detail) ? ` · ${accountDetail(a.detail)}` : ""}
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-sand-12 tabular-nums">
                      {inr(balances.get(a.id) ?? 0)}
                    </span>
                  </SelectRow>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader
              title="People"
              action={
                <Button size="sm" icon={UserPlus} onClick={() => openAddLedger("person")}>
                  Add person
                </Button>
              }
            />
            <div className="mx-5 mb-2 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-jade-3 px-3 py-2">
                <p className="text-xs text-jade-12/80">Total owed to you</p>
                <p className="text-base font-semibold text-jade-12 tabular-nums">{inr(nw.receivables)}</p>
              </div>
              <div className="rounded-lg bg-red-3 px-3 py-2">
                <p className="text-xs text-red-12/80">Total you owe</p>
                <p className="text-base font-semibold text-red-12 tabular-nums">{inr(nw.payables)}</p>
              </div>
            </div>
            <ul className="divide-y divide-sand-4 pb-2" role="list">
              {sortedPeople.map((p) => {
                const bal = balances.get(p.id) ?? 0;
                return (
                  <li key={p.id}>
                    <SelectRow active={selected === p.id} onClick={() => setSelected(p.id)}>
                      <span
                        className={cn(
                          "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                          bal > 0
                            ? "bg-jade-3 text-jade-12"
                            : bal < 0
                              ? "bg-red-3 text-red-12"
                              : "bg-sand-4 text-sand-11",
                        )}
                        aria-hidden
                      >
                        {p.name
                          .split(" ")
                          .map((w) => w[0])
                          .join("")
                          .slice(0, 2)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-sand-12">{p.name}</span>
                        <span className="mt-0.5 block">
                          <BalanceTag balance={bal} />
                        </span>
                      </span>
                      <span
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          bal > 0 ? "text-jade-11" : bal < 0 ? "text-red-11" : "text-sand-11",
                        )}
                      >
                        {inr(Math.abs(bal))}
                      </span>
                    </SelectRow>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <Card className="xl:sticky xl:top-6">
          {account || person ? (
            <>
              <div
                ref={previewHeaderRef}
                className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5"
              >
                <div className="flex items-center gap-3">
                  {account ? (
                    <AccountChip kind={account.kind} account={account} className="size-11" />
                  ) : (
                    <span
                      className="inline-flex size-11 items-center justify-center rounded-full bg-sand-4 text-sm font-semibold text-sand-11"
                      aria-hidden
                    >
                      {person!.name
                        .split(" ")
                        .map((w) => w[0])
                        .join("")
                        .slice(0, 2)}
                    </span>
                  )}
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight text-sand-12">
                      {account?.name ?? person!.name}
                    </h2>
                    <p className="text-[13px] text-sand-11">
                      {account
                        ? `${accountKindLabel[account.kind]}${accountDetail(account.detail) ? ` · ${accountDetail(account.detail)}` : ""}`
                        : "Person account"}
                    </p>
                  </div>
                </div>
                <Button size="sm" onClick={() => navigate("ledger", { ledgerId: selected })}>
                  Open Ledger <ArrowRight className="size-3.5" aria-hidden />
                </Button>
              </div>

              <LedgerStatement
                ledger={account ?? person!}
                isPerson={!!person}
                onOpen={openTx}
                preview
                availableHeight={previewHeight}
              />
            </>
          ) : (
            <EmptyState
              icon={Info}
              title="Select an account or person"
              body="Their balance and ledger preview will appear here."
            />
          )}
        </Card>
      </div>
    </>
  );
}

function Summary({ label, value, cls, sub }: { label: string; value: string; cls: string; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-[13px] font-medium text-sand-11">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-semibold tracking-tight tabular-nums", cls)}>{value}</p>
      {sub && <p className="mt-1 text-xs text-sand-11">{sub}</p>}
    </Card>
  );
}

function SelectRow({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex w-full items-center gap-3 border-l-2 px-5 py-2.5 text-left transition-colors focus-visible:-outline-offset-2",
        active ? "border-teal-11 bg-teal-2" : "border-transparent hover:bg-sand-2",
      )}
    >
      {children}
    </button>
  );
}
