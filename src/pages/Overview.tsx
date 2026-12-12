import { useMonthShortcuts } from "../hooks/use-keyboard-shortcut";
import { MetricGrid } from "../components/ui/metric-card";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  PiggyBank,
  TrendingUp,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { CashflowChart } from "../components/charts";
import { CompactTxList } from "../components/txlist";
import {
  AccountChip,
  PersonChip,
  Badge,
  Button,
  Card,
  CardHeader,
  MetricCard,
  PageHeader,
  Select,
} from "../components/ui";
import { addDays, fmtDate, inr, monthLabel, monthRange, pct, todayIST } from "../lib/format";
import {
  balancesAsOf,
  defaultActivityMonth,
  flowsBetween,
  ledgerStartDate,
  monthlyFlows,
  netWorthAsOf,
  previousMonthToDate,
} from "../lib/ledger";
import { usePageSearch } from "../navigation";
import { useStore } from "../store";
import { useUI } from "../ui-context";
import { cn } from "../utils/cn";
import { accountDetail } from "../lib/account-detail";

export default function Overview() {
  const { state } = useStore();
  const { navigate, openTx } = useUI();
  const { accounts, people, transactions } = state;
  const asOf = todayIST();
  const dataStart = ledgerStartDate(state, asOf);
  const months = useMemo(() => monthRange(dataStart.slice(0, 7), asOf.slice(0, 7)), [dataStart, asOf]);

  const { params, patch } = usePageSearch();
  const defaultMonth = useMemo(() => defaultActivityMonth(transactions, asOf), [transactions, asOf]);
  const hasExplicitMonth = !!params.month && months.includes(params.month);
  const month = hasExplicitMonth ? params.month! : defaultMonth;
  const setMonth = (month: string) => patch({ month });
  useMonthShortcuts(months, month, setMonth);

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
  const cur = flows[idx] ?? { month, income: 0, expense: 0, net: 0 };
  const isCurrent = month === asOf.slice(0, 7);
  // Month to date is compared with the same day range of the previous month, not its full total.
  const { from: prevFrom, to: prevTo } = previousMonthToDate(asOf);
  const prev = useMemo(() => {
    if (idx <= 0) return null;
    return isCurrent ? flowsBetween(transactions, prevFrom, prevTo) : flows[idx - 1];
  }, [idx, isCurrent, flows, transactions, prevFrom, prevTo]);
  const against = isCurrent
    ? `${Number(prevFrom.slice(8))}–${Number(prevTo.slice(8))} ${monthLabel(prevFrom.slice(0, 7), true)}`
    : "last month";
  const chartData = flows.slice(Math.max(0, idx - 5), idx + 1);
  const rate = cur.income > 0 ? cur.net / cur.income : NaN;

  const balances = useMemo(
    () => balancesAsOf(accounts, people, transactions, asOf),
    [accounts, people, transactions, asOf],
  );

  const owedToYou = people
    .map((p) => ({ p, bal: balances.get(p.id) ?? 0 }))
    .filter((x) => x.bal > 0.005)
    .sort((a, b) => b.bal - a.bal);
  const youOwe = people
    .map((p) => ({ p, bal: balances.get(p.id) ?? 0 }))
    .filter((x) => x.bal < -0.005)
    .sort((a, b) => a.bal - b.bal);

  const rankedAccounts = accounts
    .filter((account) => !account.archived)
    .sort((a, b) => Math.abs(balances.get(b.id) ?? 0) - Math.abs(balances.get(a.id) ?? 0));
  const topAccounts = rankedAccounts.filter((account, index) => index < 5 || account.kind === "cash");

  const peopleContentRef = useRef<HTMLDivElement>(null);
  const transactionHeaderRef = useRef<HTMLDivElement>(null);
  const [recentCount, setRecentCount] = useState(9);
  useLayoutEffect(() => {
    const content = peopleContentRef.current;
    const header = transactionHeaderRef.current;
    if (!content || !header) return;
    const update = () => {
      // Reserve the transaction table heading and bottom padding; fill the remaining height with rows.
      setRecentCount(
        Math.max(
          1,
          Math.floor(
            (content.getBoundingClientRect().height - header.getBoundingClientRect().height - 44) / 48,
          ),
        ),
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(content);
    observer.observe(header);
    update();
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <div className="flex min-w-0 max-w-full items-center gap-1" role="group" aria-label="Select month">
            <Button
              variant="secondary"
              size="md"
              aria-label="Previous month"
              aria-keyshortcuts="ArrowLeft"
              title="Previous month (←)"
              disabled={idx <= 0}
              onClick={() => setMonth(months[idx - 1])}
              className="w-9 px-0"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </Button>
            <div className="w-36 min-w-0 sm:w-40">
              <Select
                aria-label="Month"
                value={month}
                onValueChange={(value) => setMonth(value)}
                className="font-medium"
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
              size="md"
              aria-label="Next month"
              aria-keyshortcuts="ArrowRight"
              title="Next month (→)"
              disabled={idx >= months.length - 1}
              onClick={() => setMonth(months[idx + 1])}
              className="w-9 px-0"
            >
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        }
      />

      {/* Key figures */}
      <div className="mb-5">
        <MetricGrid>
          <MetricCard
            label="Net worth"
            value={inr(nw.net)}
            tone="teal"
            icon={PiggyBank}
            hint={
              delta !== null ? (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <TrendingUp className="size-3.5" aria-hidden />
                  <span className="font-medium tabular-nums">{inr(delta, { sign: true })}</span> vs{" "}
                  {fmtDate(compareDate)}
                </span>
              ) : (
                `Tracking began ${fmtDate(dataStart)}`
              )
            }
          />

          <Stat
            label={isCurrent ? "Income · month to date" : "Income"}
            value={inr(cur.income)}
            icon={ArrowDownLeft}
            tone="jade"
            hint={compare(cur.income, prev?.income, "income", against)}
          />
          <Stat
            label={isCurrent ? "Expenses · month to date" : "Expenses"}
            value={inr(cur.expense)}
            icon={ArrowUpRight}
            tone="violet"
            hint={compare(cur.expense, prev?.expense, "expenses", against)}
          />
          <Stat
            label="Net savings"
            value={inr(cur.net, { sign: cur.net !== 0 })}
            icon={PiggyBank}
            tone="teal"
            hint={isFinite(rate) ? `${pct(rate)} savings rate` : "No income this month"}
          />
        </MetricGrid>
      </div>

      <div className="grid items-stretch gap-5 xl:grid-cols-12">
        <Card className="xl:col-span-8">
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
        <Card className="flex flex-col xl:col-span-4">
          <div>
            <CardHeader
              title="Account balances"
              action={
                <Button variant="ghost" size="sm" onClick={() => navigate("accounts")}>
                  Manage
                </Button>
              }
            />
          </div>
          <ul className="flex flex-1 flex-col divide-y divide-sand-4 pb-2">
            {topAccounts.map((a) => (
              <li key={a.id} className="flex flex-1">
                <button
                  type="button"
                  onClick={() => navigate("accounts", { selected: a.id })}
                  className="flex min-h-14 w-full items-center gap-3 px-5 py-2 text-left hover:bg-sand-2 focus-visible:-outline-offset-2"
                >
                  <AccountChip kind={a.kind} account={a} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-sand-12">{a.name}</span>
                    {accountDetail(a.detail) && (
                      <span className="block truncate text-xs text-sand-11">{accountDetail(a.detail)}</span>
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
        <Card className="flex flex-col xl:col-span-8">
          <div ref={transactionHeaderRef}>
            <CardHeader
              title="Recent transactions"
              action={
                <Button variant="ghost" size="sm" onClick={() => navigate("transactions")}>
                  View all <ArrowRight className="size-3.5" aria-hidden />
                </Button>
              }
            />
          </div>
          <div className="min-w-0 pb-2 xl:flex xl:flex-1 xl:flex-col xl:[&>div]:flex-1 xl:[&_table]:h-full">
            <CompactTxList
              showSplitBreakdown={false}
              txs={transactions.slice(0, recentCount)}
              rowClassName="h-12"
              onOpen={openTx}
            />
          </div>
        </Card>
        <Card className="xl:col-span-4">
          <div ref={peopleContentRef} className="space-y-4 p-5">
            <PeopleBlock
              title="Owed to you"
              tone="jade"
              total={owedToYou.reduce((s, x) => s + x.bal, 0)}
              rows={owedToYou}
              onSelect={(id) => navigate("accounts", { selected: id })}
              empty="Nobody owes you anything."
            />
            <PeopleBlock
              title="You owe"
              tone="red"
              total={-youOwe.reduce((s, x) => s + x.bal, 0)}
              rows={youOwe}
              onSelect={(id) => navigate("accounts", { selected: id })}
              empty="You don’t owe anyone."
            />
          </div>
        </Card>
      </div>
    </>
  );
}

function compare(cur: number, prev: number | undefined, noun: string, against: string) {
  if (prev === undefined) return "First tracked month";
  if (prev === 0) return `No ${noun} ${against === "last month" ? against : `in ${against}`}`;
  const d = (cur - prev) / prev;
  return `${d >= 0 ? "▲" : "▼"} ${pct(Math.abs(d))} vs ${against}`;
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
  return <MetricCard label={label} value={value} hint={hint} icon={Icon} tone={tone} />;
}

function PeopleBlock({
  title,
  tone,
  total,
  rows,
  onSelect,
  empty,
}: {
  title: string;
  tone: "jade" | "red";
  total: number;
  rows: { p: { id: string; name: string }; bal: number }[];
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
        <ul className="-mx-2 divide-y divide-sand-4">
          {rows.map(({ p, bal }) => {
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onSelect(p.id)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-sand-2"
                >
                  <PersonChip person={p} balance={bal} className="size-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-sand-12">{p.name}</span>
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
