import { useMemo } from "react";
import { LineChart } from "../../components/charts";
import { Card, CardHeader } from "../../components/ui";
import { TODAY, monthEnd, monthLabel, monthLabelYear } from "../../lib/format";
import { netWorthAsOf } from "../../lib/ledger";
import { useLedgerStore } from "../../store";

export function AccountsTab({ months }: { months: string[] }) {
  const { state } = useLedgerStore();
  const { accounts, people, transactions } = state;

  const nwSeries = useMemo(
    () =>
      months.map((m) => {
        const asOf = monthEnd(m) > TODAY ? TODAY : monthEnd(m);
        const nw = netWorthAsOf(accounts, people, transactions, asOf);
        return { m, asOf, nw };
      }),
    [months, accounts, people, transactions],
  );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Net worth at month-end"
          subtitle="All time · Accounts & cash + owed to you − you owe. The latest point is today."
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
