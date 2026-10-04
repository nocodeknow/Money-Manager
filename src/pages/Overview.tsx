import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  PiggyBank,
  TrendingUp,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { CashflowChart } from "../components/charts";
import { CompactTxList } from "../components/txlist";
import { AccountChip, Badge, Button, Card, CardHeader, PageHeader, Select } from "../components/ui";
import { TODAY, addDays, fmtDate, inr, monthLabel, monthRange, pct } from "../lib/format";
import { balancesAsOf, ledgerStartDate, monthlyFlows, netWorthAsOf } from "../lib/ledger";
import { usePageSearch } from "../navigation";
import { useStore } from "../store";
import { useUI } from "../ui-context";
import { cn } from "../utils/cn";
import { accountDetail } from "../lib/account-detail";

function useCardHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, height] as const;
}

export default function Overview() {
  const { state } = useStore();
  const { navigate, openTx } = useUI();
  const { accounts, people, transactions } = state;
  const dataStart = ledgerStartDate(state, TODAY);
  const months = useMemo(() => monthRange(dataStart.slice(0, 7), TODAY.slice(0, 7)), [dataStart]);

  const { params, patch } = usePageSearch();
  const month = params.month && months.includes(params.month) ? params.month : TODAY.slice(0, 7);
  const asOf = TODAY;
  const setMonth = (month: string) => patch({ month });

  const nw = useMemo(
    () => netWorthAsOf(accounts, people, transactions, asOf),
    [accounts, people, transactions, asOf],
  );
  const compareDate = addDays(asOf, -30);
  const nwPrev = useMemo(
    () => (compareDate >= dataStart ? netWorthAsOf(accounts, people, transactions, compareDate) : null),
    [accounts, people, transactions, compareDate, dataStart],
  );
  const delta = nwPrev ? nw.net - nwPrev.net : null;

  const flows = useMemo(() => monthlyFlows(transactions, months), [transactions, months]);
  const idx = months.indexOf(month);
  const cur = flows[idx];
  const prev = idx > 0 ? flows[idx - 1] : null;
  const chartData = flows.slice(Math.max(0, idx - 5), idx + 1);
  const rate = cur.income > 0 ? cur.net / cur.income : NaN;

  const balances = useMemo(
    () => balancesAsOf(accounts, people, transactions, TODAY),
    [accounts, people, transactions],
  );

  const owedToYou = people
    .map((p) => ({ p, bal: balances.get(p.id) ?? 0 }))
    .filter((x) => x.bal > 0.005)
    .sort((a, b) => b.bal - a.bal);
  const youOwe = people
    .map((p) => ({ p, bal: balances.get(p.id) ?? 0 }))
    .filter((x) => x.bal < -0.005)
    .sort((a, b) => a.bal - b.bal);
  const lastActivity = (id: string) => transactions.find((t) => t.lines.some((l) => l.ledgerId === id))?.date;

  const [cashflowCardRef, cashflowCardHeight] = useCardHeight();
  const [peopleCardRef, peopleCardHeight] = useCardHeight();
  const [recentHeaderRef, recentHeaderHeight] = useCardHeight();
  const [accountHeaderRef, accountHeaderHeight] = useCardHeight();
  const rankedAccounts = [...accounts].sort(
    (a, b) => Math.abs(balances.get(b.id) ?? 0) - Math.abs(balances.get(a.id) ?? 0),
  );
  const accountCount = cashflowCardHeight
    ? Math.max(0, Math.floor((cashflowCardHeight - accountHeaderHeight - 10) / 56))
    : 5;
  const topAccounts = rankedAccounts.slice(0, accountCount);

  const isCurrent = month === TODAY.slice(0, 7);

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <div className="flex items-center gap-1" role="group" aria-label="Select month">
            <Button
              variant="secondary"
              size="sm"
              aria-label="Previous month"
              disabled={idx <= 0}
              onClick={() => setMonth(months[idx - 1])}
              className="w-8 px-0"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <div className="w-40">
              <Select
                aria-label="Month"
                value={month}
                onValueChange={(value) => setMonth(value)}
                className="h-8 text-[13px] font-medium"
              >
                {[...months].reverse().map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Next month"
              disabled={idx >= months.length - 1}
              onClick={() => setMonth(months[idx + 1])}
              className="w-8 px-0"
            >
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        }
      />

      {/* Key figures */}
      <div className="mb-5 grid gap-4 xl:grid-cols-[1.35fr_1fr_1fr_1fr]">
        <Card className="border-teal-6 bg-teal-2 p-5 xl:row-span-1">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[13px] font-medium text-teal-12">Net worth</p>
          </div>
          <p className="mt-2 text-[32px] leading-none font-semibold tracking-tight text-teal-12 tabular-nums">
            {inr(nw.net)}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-teal-12/80">
            {delta !== null ? (
              <>
                <TrendingUp className="size-3.5" aria-hidden />
                <span className="font-medium tabular-nums">{inr(delta, { sign: true })}</span> vs{" "}
                {fmtDate(compareDate)}
              </>
            ) : (
              "Tracking began 1 Dec 2025"
            )}
          </p>
        </Card>

        <Stat
          label={isCurrent ? "Income · month to date" : "Income"}
          value={inr(cur.income)}
          icon={ArrowDownLeft}
          tone="jade"
          hint={compare(cur.income, prev?.income, "income")}
        />
        <Stat
          label={isCurrent ? "Expenses · month to date" : "Expenses"}
          value={inr(cur.expense)}
          icon={ArrowUpRight}
          tone="violet"
          hint={compare(cur.expense, prev?.expense, "expenses")}
        />
        <Stat
          label="Net savings"
          value={inr(cur.net, { sign: cur.net !== 0 })}
          icon={PiggyBank}
          tone="teal"
          hint={isFinite(rate) ? `${pct(rate)} savings rate` : "No income this month"}
        />
      </div>

      <div className="space-y-5">
        <div className="grid items-start gap-5 xl:grid-cols-12">
          <div ref={cashflowCardRef} className="xl:col-span-8">
            <Card>
              <CardHeader
                title="Cash flow"
                action={
                  <Button variant="ghost" size="sm" onClick={() => navigate("reports")}>
                    Full reports <ArrowRight className="size-3.5" aria-hidden />
                  </Button>
                }
              />
              <div className="px-5 pb-5">
                <CashflowChart data={chartData} />
              </div>
            </Card>
          </div>
          <div className="xl:col-span-4">
            <Card
              className="flex flex-col overflow-hidden xl:h-[var(--cashflow-height)]"
              style={{ "--cashflow-height": `${cashflowCardHeight || 400}px` } as CSSProperties}
            >
              <div ref={accountHeaderRef}>
                <CardHeader
                  title="Account balances"
                  action={
                    <Button variant="ghost" size="sm" onClick={() => navigate("accounts")}>
                      Manage
                    </Button>
                  }
                />
              </div>
              <ul className="min-h-0 divide-y divide-sand-4 pb-2">
                {topAccounts.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => navigate("accounts", { selected: a.id })}
                      className="flex h-14 w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-sand-2 focus-visible:-outline-offset-2"
                    >
                      <AccountChip kind={a.kind} account={a} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-sand-12">{a.name}</span>
                        {accountDetail(a.detail) && (
                          <span className="block truncate text-xs text-sand-11">
                            {accountDetail(a.detail)}
                          </span>
                        )}
                      </span>
                      <span className="text-sm font-semibold text-sand-12 tabular-nums">
                        {inr(balances.get(a.id) ?? 0)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
        <div className="grid items-start gap-5 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <Card
              className="flex flex-col overflow-hidden xl:h-[var(--people-height)]"
              style={{ "--people-height": `${peopleCardHeight || 450}px` } as CSSProperties}
            >
              <div ref={recentHeaderRef}>
                <CardHeader
                  title="Recent transactions"
                  action={
                    <Button variant="ghost" size="sm" onClick={() => navigate("transactions")}>
                      View all <ArrowRight className="size-3.5" aria-hidden />
                    </Button>
                  }
                />
              </div>
              <div className="min-h-0 flex-1 overflow-hidden pb-2">
                <CompactTxList
                  txs={transactions.slice(
                    0,
                    peopleCardHeight
                      ? Math.max(0, Math.floor((peopleCardHeight - recentHeaderHeight - 10) / 65))
                      : 7,
                  )}
                  rowClassName="h-16"
                  onOpen={openTx}
                />
              </div>
            </Card>
          </div>
          <div ref={peopleCardRef} className="xl:col-span-4">
            <Card>
              <div className="space-y-4 p-5">
                <PeopleBlock
                  title="Owed to you"
                  tone="jade"
                  total={owedToYou.reduce((s, x) => s + x.bal, 0)}
                  rows={owedToYou}
                  lastActivity={lastActivity}
                  onSelect={(id) => navigate("accounts", { selected: id })}
                  empty="Nobody owes you anything."
                />
                <PeopleBlock
                  title="You owe"
                  tone="red"
                  total={-youOwe.reduce((s, x) => s + x.bal, 0)}
                  rows={youOwe}
                  lastActivity={lastActivity}
                  onSelect={(id) => navigate("accounts", { selected: id })}
                  empty="You don’t owe anyone."
                />
              </div>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}

function compare(cur: number, prev: number | undefined, noun: string) {
  if (prev === undefined) return "First tracked month";
  if (prev === 0) return `No ${noun} last month`;
  const d = (cur - prev) / prev;
  return `${d >= 0 ? "▲" : "▼"} ${pct(Math.abs(d))} vs last month`;
}

function Stat({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof PiggyBank;
  tone: "jade" | "violet" | "teal";
}) {
  const cls = {
    jade: { chip: "bg-jade-3 text-jade-11", val: "text-jade-12" },
    violet: { chip: "bg-violet-3 text-violet-11", val: "text-violet-12" },
    teal: { chip: "bg-teal-3 text-teal-11", val: "text-teal-12" },
  }[tone];
  return (
    <Card className="p-5">
      <div className="flex items-center gap-2">
        <span className={cn("inline-flex size-7 items-center justify-center rounded-lg", cls.chip)}>
          <Icon className="size-4" aria-hidden />
        </span>
        <p className="text-[13px] font-medium text-sand-11">{label}</p>
      </div>
      <p className={cn("mt-3 text-2xl font-semibold tracking-tight tabular-nums", cls.val)}>{value}</p>
      <p className="mt-1.5 text-xs text-sand-11">{hint}</p>
    </Card>
  );
}

function PeopleBlock({
  title,
  tone,
  total,
  rows,
  lastActivity,
  onSelect,
  empty,
}: {
  title: string;
  tone: "jade" | "red";
  total: number;
  rows: { p: { id: string; name: string }; bal: number }[];
  lastActivity: (id: string) => string | undefined;
  onSelect: (id: string) => void;
  empty: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-xs font-medium tracking-wide text-sand-11 uppercase">{title}</p>
        <Badge tone={tone}>{inr(total)}</Badge>
      </div>
      {rows.length === 0 ? (
        <p className="py-2 text-[13px] text-sand-11">{empty}</p>
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {rows.map(({ p, bal }) => {
            const la = lastActivity(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onSelect(p.id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-sand-2"
                >
                  <span
                    className={cn(
                      "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      tone === "jade" ? "bg-jade-3 text-jade-12" : "bg-red-3 text-red-12",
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
                    <span className="block text-xs text-sand-11">
                      {la ? `Last activity ${fmtDate(la)}` : "Opening balance"}
                    </span>
                  </span>
                  <span className="text-right">
                    <span
                      className={cn(
                        "block text-sm font-semibold tabular-nums",
                        tone === "jade" ? "text-jade-11" : "text-red-11",
                      )}
                    >
                      {inr(Math.abs(bal))}
                    </span>
                    <span className="block text-xs text-sand-11">{bal > 0 ? "owes you" : "you owe"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
