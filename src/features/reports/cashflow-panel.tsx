import { ArrowDownLeft, ArrowUpRight, PiggyBank, Percent } from "lucide-react";
import { MetricGrid } from "../../components/ui/metric-card";
import { CashflowChart } from "../../components/charts";
import { Card, CardHeader, MetricCard, Th } from "../../components/ui";
import { inr, monthLabel, pct, r2, todayIST } from "../../lib/format";
import { monthlyFlows } from "../../lib/ledger";

export function CashflowTab({
  flows,
  trendFlows,
  trendLabel = "All time",
}: {
  flows: ReturnType<typeof monthlyFlows>;
  trendFlows: ReturnType<typeof monthlyFlows>;
  /** Span covered by the chart and month-by-month table. */
  trendLabel?: string;
}) {
  const income = r2(flows.reduce((s, f) => s + f.income, 0));
  const expense = r2(flows.reduce((s, f) => s + f.expense, 0));
  const net = r2(income - expense);
  const rate = income > 0 ? net / income : NaN;
  const currentMonth = todayIST().slice(0, 7);
  const allIncome = r2(trendFlows.reduce((sum, flow) => sum + flow.income, 0));
  const allExpense = r2(trendFlows.reduce((sum, flow) => sum + flow.expense, 0));
  const allNet = r2(allIncome - allExpense);
  const allRate = allIncome > 0 ? allNet / allIncome : NaN;
  const avgHint = (n: number) => (flows.length > 0 ? `${inr(n / flows.length)} / month avg` : undefined);
  return (
    <div className="space-y-5">
      <MetricGrid>
        <MetricCard
          label="Total income"
          icon={ArrowDownLeft}
          value={inr(income)}
          tone="jade"
          hint={avgHint(income)}
        />
        <MetricCard
          label="Total expenses"
          icon={ArrowUpRight}
          value={inr(expense)}
          tone="violet"
          hint={avgHint(expense)}
        />
        <MetricCard
          label="Net savings"
          icon={PiggyBank}
          value={inr(net, { sign: true })}
          tone="teal"
          hint={avgHint(net)}
        />
        <MetricCard
          label="Savings rate"
          icon={Percent}
          value={isFinite(rate) ? pct(rate, 1) : "—"}
          tone="teal"
        />
      </MetricGrid>

      <Card>
        <CardHeader title="Monthly income, expenses & net savings" subtitle={trendLabel} />
        <div className="px-5 pb-5">
          <CashflowChart data={trendFlows} height={320} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Month by month" subtitle={trendLabel} />
        <div className="relative max-w-full overflow-x-auto scroll-thin">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <Th>Month</Th>
                <Th align="right">Income</Th>
                <Th align="right">Expenses</Th>
                <Th align="right">Net savings</Th>
                <Th align="right">Savings rate</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-4">
              {trendFlows.map((f) => {
                const r = f.income > 0 ? f.net / f.income : NaN;
                return (
                  <tr key={f.month} className="hover:bg-sand-2">
                    <td className="px-4 py-2.5 font-medium text-sand-12">
                      {monthLabel(f.month)}
                      {f.month === currentMonth && (
                        <span className="ml-2 text-xs font-normal text-sand-11">month to date</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right text-jade-11 tabular-nums">{inr(f.income)}</td>
                    <td className="px-4 py-2.5 text-right text-violet-11 tabular-nums">{inr(f.expense)}</td>
                    <td className="px-4 py-2.5 text-right font-medium text-sand-12 tabular-nums">
                      {inr(f.net, { sign: true })}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="inline-flex items-center justify-end gap-2">
                        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-sand-4" aria-hidden>
                          <span
                            className="block h-full rounded-full bg-teal-9"
                            style={{ width: `${Math.max(0, Math.min(1, isFinite(r) ? r : 0)) * 100}%` }}
                          />
                        </span>
                        <span className="w-12 tabular-nums text-sand-12">{isFinite(r) ? pct(r) : "—"}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-sand-6 bg-sand-2 font-semibold">
                <td className="px-4 py-3 text-sand-12">Total · {trendFlows.length} months</td>
                <td className="px-4 py-3 text-right text-jade-11 tabular-nums">{inr(allIncome)}</td>
                <td className="px-4 py-3 text-right text-violet-11 tabular-nums">{inr(allExpense)}</td>
                <td className="px-4 py-3 text-right text-sand-12 tabular-nums">
                  {inr(allNet, { sign: true })}
                </td>
                <td className="px-4 py-3 text-right text-sand-12 tabular-nums">
                  {isFinite(allRate) ? pct(allRate, 1) : "—"}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
