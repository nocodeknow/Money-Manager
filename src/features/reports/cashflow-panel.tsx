import { CashflowChart } from "../../components/charts";
import { Card, CardHeader, Th } from "../../components/ui";
import { TODAY, inr, monthLabel, pct, r2 } from "../../lib/format";
import { monthlyFlows } from "../../lib/ledger";
import { cn } from "../../utils/cn";

export function CashflowTab({
  flows,
  trendFlows,
}: {
  flows: ReturnType<typeof monthlyFlows>;
  trendFlows: ReturnType<typeof monthlyFlows>;
}) {
  const income = r2(flows.reduce((s, f) => s + f.income, 0));
  const expense = r2(flows.reduce((s, f) => s + f.expense, 0));
  const net = r2(income - expense);
  const rate = income > 0 ? net / income : NaN;
  const allIncome = r2(trendFlows.reduce((sum, flow) => sum + flow.income, 0));
  const allExpense = r2(trendFlows.reduce((sum, flow) => sum + flow.expense, 0));
  const allNet = r2(allIncome - allExpense);
  const allRate = allIncome > 0 ? allNet / allIncome : NaN;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-4">
        <Kpi
          label="Total income"
          value={inr(income)}
          cls="text-jade-12"
          hint={`${inr(income / flows.length)} / month avg`}
        />
        <Kpi
          label="Total expenses"
          value={inr(expense)}
          cls="text-violet-12"
          hint={`${inr(expense / flows.length)} / month avg`}
        />
        <Kpi
          label="Net savings"
          value={inr(net, { sign: true })}
          cls="text-teal-12"
          hint={`${inr(net / flows.length)} / month avg`}
        />
        <Kpi
          label="Savings rate"
          value={isFinite(rate) ? pct(rate, 1) : "—"}
          cls="text-teal-12"
          hint="Net savings ÷ income"
        />
      </div>

      <Card>
        <CardHeader title="Monthly income, expenses & net savings" subtitle="All time" />
        <div className="px-5 pb-5">
          <CashflowChart data={trendFlows} height={320} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Month by month" subtitle="All time" />
        <div className="overflow-x-auto scroll-thin">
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
              {[...trendFlows].reverse().map((f) => {
                const r = f.income > 0 ? f.net / f.income : NaN;
                return (
                  <tr key={f.month} className="hover:bg-sand-2">
                    <td className="px-4 py-2.5 font-medium text-sand-12">
                      {monthLabel(f.month)}
                      {f.month === TODAY.slice(0, 7) && (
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

function Kpi({ label, value, hint, cls }: { label: string; value: string; hint: string; cls: string }) {
  return (
    <Card className="p-4">
      <p className="text-[13px] font-medium text-sand-11">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-semibold tracking-tight tabular-nums", cls)}>{value}</p>
      <p className="mt-1 text-xs text-sand-11">{hint}</p>
    </Card>
  );
}
