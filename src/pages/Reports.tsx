import { useMemo } from "react";
import { PageHeader, Select, Tabs } from "../components/ui";
import { AccountsTab } from "../features/reports/accounts-panel";
import { CashflowTab } from "../features/reports/cashflow-panel";
import { CategoriesTab } from "../features/reports/categories-panel";
import { TODAY, monthRange, monthLabel } from "../lib/format";
import { defaultActivityMonth, ledgerStartDate, monthlyFlows } from "../lib/ledger";
import { usePageSearch } from "../navigation";
import { useLedgerStore } from "../store";

type Tab = "cashflow" | "categories" | "accounts";

export default function Reports() {
  const { state } = useLedgerStore();
  const { params, patch } = usePageSearch();
  const tab = params.tab ?? "cashflow";
  const setTab = (tab: Tab) => patch({ tab });
  const setPeriod = (period: string) => patch({ month: period === "all" ? undefined : period, range: "all" });
  const dataStart = ledgerStartDate(state, TODAY);
  const through = state.transactions.reduce(
    (latest, tx) => (tx.date > latest ? tx.date : latest),
    TODAY > dataStart ? TODAY : dataStart,
  );
  const allMonths = useMemo(
    () => monthRange(dataStart.slice(0, 7), through.slice(0, 7)),
    [dataStart, through],
  );
  const defaultMonth = useMemo(() => defaultActivityMonth(state.transactions, TODAY), [state.transactions]);
  const period =
    params.month && allMonths.includes(params.month)
      ? params.month
      : params.range === "all"
        ? "all"
        : defaultMonth;
  const months = useMemo(() => (period === "all" ? allMonths : [period]), [period, allMonths]);
  const flows = useMemo(() => monthlyFlows(state.transactions, months), [state.transactions, months]);

  const trendFlows = useMemo(
    () => monthlyFlows(state.transactions, allMonths),
    [state.transactions, allMonths],
  );

  return (
    <>
      <PageHeader
        title="Reports"
        actions={
          <div className="w-44">
            <Select aria-label="Report period" value={period} onValueChange={setPeriod}>
              <option value="all">All time</option>
              {[...allMonths].reverse().map((month) => (
                <option key={month} value={month}>
                  {monthLabel(month)}
                </option>
              ))}
            </Select>
          </div>
        }
      />
      {!params.month && params.range !== "all" && period !== TODAY.slice(0, 7) && (
        <p className="mb-5 text-sm text-sand-11">
          No entries this month. Showing {monthLabel(period)}, the latest month with entries.
        </p>
      )}
      <Tabs
        idPrefix="reports"
        label="Report sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "cashflow", label: "Cash flow" },
          { value: "categories", label: "Categories" },
          { value: "accounts", label: "Accounts & net worth" },
        ]}
      />
      <div id="reports-panel" role="tabpanel" aria-labelledby={`reports-tab-${tab}`} className="pt-6">
        {tab === "cashflow" && <CashflowTab flows={flows} trendFlows={trendFlows} />}
        {tab === "categories" && <CategoriesTab months={months} />}
        {tab === "accounts" && <AccountsTab months={allMonths} />}
      </div>
    </>
  );
}
