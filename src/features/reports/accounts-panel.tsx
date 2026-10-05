import { useMemo } from "react";
import { LineChart } from "../../components/charts";
import { AccountChip, Card, CardHeader, Th } from "../../components/ui";
import { TODAY, inr, monthEnd, monthLabel, monthLabelYear } from "../../lib/format";
import { balancesAsOf, ledgerKind, netWorthAsOf } from "../../lib/ledger";
import { useLedgerStore } from "../../store";

export function AccountsTab({ months }: { months: string[] }) {
  const { state } = useLedgerStore();
  const { accounts, people, transactions } = state;
  const set = useMemo(() => new Set(months), [months]);

  const nwSeries = useMemo(
    () =>
      months.map((m) => {
        const asOf = monthEnd(m) > TODAY ? TODAY : monthEnd(m);
        const nw = netWorthAsOf(accounts, people, transactions, asOf);
        const bal = balancesAsOf(accounts, people, transactions, asOf);
        return { m, asOf, nw, bal };
      }),
    [months, accounts, people, transactions],
  );

  const flows = useMemo(() => {
    const map = new Map<
      string,
      { income: number; expense: number; tin: number; tout: number; sin: number; sout: number }
    >(accounts.map((a) => [a.id, { income: 0, expense: 0, tin: 0, tout: 0, sin: 0, sout: 0 }]));
    for (const t of transactions) {
      if (!set.has(t.date.slice(0, 7))) continue;
      for (const l of t.lines) {
        if (ledgerKind(l.ledgerId) !== "asset") continue;
        const row = map.get(l.ledgerId);
        if (!row) continue;
        const eff = l.debit - l.credit;
        if (t.type === "split") {
          row.sin += l.debit;
          row.sout += l.credit;
        } else if (t.type === "income") row.income += eff;
        else if (t.type === "expense") row.expense += -eff;
        else if (eff >= 0) row.tin += eff;
        else row.tout += -eff;
      }
    }
    return accounts.map((a) => ({ a, ...map.get(a.id)! }));
  }, [accounts, transactions, set]);

  const tot = flows.reduce(
    (s, f) => ({
      income: s.income + f.income,
      expense: s.expense + f.expense,
      tin: s.tin + f.tin,
      tout: s.tout + f.tout,
      sin: s.sin + f.sin,
      sout: s.sout + f.sout,
    }),
    { income: 0, expense: 0, tin: 0, tout: 0, sin: 0, sout: 0 },
  );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Net worth at month-end"
          subtitle="Accounts & cash + owed to you − you owe. The latest point is today."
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

      <Card>
        <CardHeader
          title="Account-aware totals"
          subtitle="What moved through each account in this period, with split allocations shown separately"
        />
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full min-w-[1040px] text-sm">
            <thead>
              <tr>
                <Th>Account</Th>
                <Th align="right">Income (simple)</Th>
                <Th align="right">Expenses (simple)</Th>
                <Th align="right">Transfers in</Th>
                <Th align="right">Transfers out</Th>
                <Th align="right">Split in</Th>
                <Th align="right">Split out</Th>
                <Th align="right">Net change</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-4">
              {flows.map((f) => {
                const net = f.income - f.expense + f.tin - f.tout + f.sin - f.sout;
                return (
                  <tr key={f.a.id} className="hover:bg-sand-2">
                    <td className="px-4 py-2.5 font-medium text-sand-12">
                      <span className="inline-flex items-center gap-2">
                        <AccountChip kind={f.a.kind} account={f.a} className="size-6" />
                        <span>{f.a.name}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-jade-11 tabular-nums">{inr(f.income)}</td>
                    <td className="px-4 py-2.5 text-right text-violet-11 tabular-nums">{inr(f.expense)}</td>
                    <td className="px-4 py-2.5 text-right text-blue-11 tabular-nums">{inr(f.tin)}</td>
                    <td className="px-4 py-2.5 text-right text-blue-11 tabular-nums">{inr(f.tout)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{inr(f.sin)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{inr(f.sout)}</td>
                    <td className="px-4 py-2.5 text-right font-medium text-sand-12 tabular-nums">
                      {inr(net, { sign: true })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-sand-6 bg-sand-2 font-semibold">
                <td className="px-4 py-3 text-sand-12">All accounts</td>
                <td className="px-4 py-3 text-right text-jade-11 tabular-nums">{inr(tot.income)}</td>
                <td className="px-4 py-3 text-right text-violet-11 tabular-nums">{inr(tot.expense)}</td>
                <td className="px-4 py-3 text-right text-blue-11 tabular-nums">{inr(tot.tin)}</td>
                <td className="px-4 py-3 text-right text-blue-11 tabular-nums">{inr(tot.tout)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{inr(tot.sin)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{inr(tot.sout)}</td>
                <td className="px-4 py-3 text-right text-sand-12 tabular-nums">
                  {inr(tot.income - tot.expense + tot.tin - tot.tout + tot.sin - tot.sout, { sign: true })}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="border-t border-sand-4 px-5 py-3 text-xs text-sand-11">
          Income and expenses here cover simple entries. Split columns show the full account movements without
          assuming which source funds each allocation. Category reports and cash flow include the exact income
          and expense portions of all entries.
        </p>
      </Card>

      <Card>
        <CardHeader title="Balances at month-end" subtitle="Each account, plus receivables and payables" />
        <div className="overflow-x-auto scroll-thin">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr>
                <Th>Month-end</Th>
                {accounts.map((a) => (
                  <Th key={a.id} align="right">
                    <span className="inline-flex items-center gap-2">
                      <AccountChip kind={a.kind} account={a} className="size-5" />
                      <span>{a.name}</span>
                    </span>
                  </Th>
                ))}
                <Th align="right">Owed to you</Th>
                <Th align="right">You owe</Th>
                <Th align="right">Net worth</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-4">
              {[...nwSeries].reverse().map((s) => (
                <tr key={s.m} className="hover:bg-sand-2">
                  <td className="px-4 py-2.5 font-medium whitespace-nowrap text-sand-12">
                    {monthLabelYear(s.m)}
                    {s.asOf === TODAY && (
                      <span className="ml-1.5 text-xs font-normal text-sand-11">today</span>
                    )}
                  </td>
                  {accounts.map((a) => (
                    <td key={a.id} className="px-4 py-2.5 text-right text-sand-12 tabular-nums">
                      {s.bal.has(a.id) ? inr(s.bal.get(a.id)!) : "—"}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 text-right text-jade-11 tabular-nums">
                    {inr(s.nw.receivables)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-red-11 tabular-nums">
                    {s.nw.payables ? `\u2212${inr(s.nw.payables)}` : inr(0)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold text-teal-12 tabular-nums">
                    {inr(s.nw.net)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
