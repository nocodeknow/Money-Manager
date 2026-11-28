import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Info,
  PiggyBank,
  Plus,
  UserPlus,
  Wallet,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { MetricGrid } from "../components/ui/metric-card";
import { LedgerStatement } from "../components/ledger-statement";
import {
  AccountChip,
  PersonChip,
  Button,
  Card,
  CardHeader,
  MetricCard,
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

const SIDE_BY_SIDE_QUERY = "(min-width: 1024px)";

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
  const previewCardRef = useRef<HTMLDivElement>(null);
  const setSelected = (selected: string) => {
    patch({ selected });
    if (typeof window !== "undefined" && window.matchMedia?.(SIDE_BY_SIDE_QUERY)?.matches === false) {
      requestAnimationFrame(() => {
        previewCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  };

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
  const [previewCardHeight, setPreviewCardHeight] = useState<number>();
  useLayoutEffect(() => {
    const list = listRef.current;
    const header = previewHeaderRef.current;
    if (!list || !header) return;
    const desktop = window.matchMedia?.(SIDE_BY_SIDE_QUERY);
    if (!desktop) return;
    const measure = () => {
      setPreviewCardHeight(desktop.matches ? list.getBoundingClientRect().height : undefined);
      setPreviewHeight(
        desktop.matches
          ? Math.max(0, list.getBoundingClientRect().height - header.getBoundingClientRect().height - 2)
          : undefined,
      );
    };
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

      <div className="mb-5">
        <MetricGrid>
          <MetricCard
            className="min-h-0"
            label="Net worth"
            value={inr(nw.net)}
            tone="teal"
            icon={PiggyBank}
          />
          <MetricCard className="min-h-0" label="Accounts & cash" value={inr(nw.accounts)} icon={Wallet} />
          <MetricCard
            className="min-h-0"
            label="Owed to you"
            value={`+${inr(nw.receivables)}`}
            tone="jade"
            icon={ArrowDownLeft}
          />
          <MetricCard
            className="min-h-0"
            label="You owe"
            value={`−${inr(nw.payables)}`}
            tone="red"
            icon={ArrowUpRight}
          />
        </MetricGrid>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div ref={listRef} className="min-w-0 space-y-5">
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
                      <PersonChip name={p.name} balance={bal} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-sand-12">{p.name}</span>
                      </span>
                      <span
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          bal > 0 ? "text-jade-11" : bal < 0 ? "text-red-11" : "text-sand-11",
                        )}
                      >
                        <span className="sr-only">{bal > 0 ? "Owes you " : bal < 0 ? "You owe " : ""}</span>
                        {inr(Math.abs(bal))}
                      </span>
                    </SelectRow>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <div ref={previewCardRef} className="min-w-0 scroll-mt-16 lg:sticky lg:top-6">
          <Card className="flex min-h-0 flex-col overflow-hidden" style={{ maxHeight: previewCardHeight }}>
            {account || person ? (
              <>
                <div
                  ref={previewHeaderRef}
                  className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-5 py-5"
                >
                  <div className="flex items-center gap-3">
                    {account ? (
                      <AccountChip kind={account.kind} account={account} className="size-11" />
                    ) : (
                      <PersonChip
                        name={person!.name}
                        balance={balances.get(person!.id)}
                        className="size-11 text-sm"
                      />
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

                <div className="min-h-0 overflow-hidden">
                  <LedgerStatement
                    ledger={account ?? person!}
                    isPerson={!!person}
                    onOpen={openTx}
                    preview
                    availableHeight={previewHeight}
                  />
                </div>
              </>
            ) : (
              <EmptyState icon={Info} title="Select an account or person" />
            )}
          </Card>
        </div>
      </div>
    </>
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
        "flex w-full items-center gap-3 border-l-2 px-5 py-2.5 text-left transition-colors focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal-9",
        active
          ? "border-teal-11 bg-teal-3 font-medium text-teal-12"
          : "border-transparent text-sand-12 hover:bg-sand-3/60",
      )}
    >
      {children}
    </button>
  );
}
