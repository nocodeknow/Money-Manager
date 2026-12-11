import { useMemo } from "react";
import { LineChart } from "../../components/charts";
import { Card, CardHeader } from "../../components/ui";
import { monthEnd, monthLabel, monthLabelYear, todayIST } from "../../lib/format";
import { netWorthSeries } from "../../lib/ledger";
import { useLedgerStore } from "../../store";

export function AccountsTab({
  months,
  periodLabel = "All time",
}: {
  months: string[];
  periodLabel?: string;
}) {
  const { state } = useLedgerStore();
  const { accounts, people, transactions } = state;

  const today = todayIST();
  const nwSeries = useMemo(() => {
    const asOfDates = months.map((m) => (monthEnd(m) > today ? today : monthEnd(m)));
    const values = netWorthSeries(accounts, people, transactions, asOfDates);
    return months.map((m, index) => ({ m, asOf: asOfDates[index], nw: values[index] }));
  }, [months, accounts, people, transactions, today]);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Net worth at month-end"
          subtitle={
            months.includes(today.slice(0, 7)) ? `${periodLabel} · Current month through today` : periodLabel
          }
        />
        <div className="px-5 pb-5">
          <LineChart
            label="Net worth at the end of each month"
            data={nwSeries.map((s) => ({
              label: monthLabelYear(s.m),
              full: monthLabel(s.m),
              value: s.nw.net,
            }))}
          />
        </div>
      </Card>
    </div>
  );
}
