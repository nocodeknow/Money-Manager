import { useMonthShortcuts } from "../hooks/use-keyboard-shortcut";
import { useMemo } from "react";
import { PageHeader, Select, Tabs } from "../components/ui";
import { AccountsTab } from "../features/reports/accounts-panel";
import { CashflowTab } from "../features/reports/cashflow-panel";
import { CategoriesTab } from "../features/reports/categories-panel";
import { monthLabel, monthRange, todayIST } from "../lib/format";
import { ledgerStartDate, monthlyFlows } from "../lib/ledger";
import {
  availablePeriods,
  parsePeriodValue,
  periodFromSearch,
  periodIsAvailable,
  periodLabel,
  periodMonthsWithin,
  periodSearch,
  periodStart,
  periodValue,
  type ReportPeriod,
} from "../lib/report-period";
import { usePageSearch } from "../navigation";
import { useLedgerStore } from "../store";

type Tab = "cashflow" | "categories" | "accounts";

export default function Reports() {
  const { state } = useLedgerStore();
  const { params, patch } = usePageSearch();
  const tab = params.tab ?? "cashflow";
  const setTab = (tab: Tab) => patch({ tab });
  const setPeriod = (value: string) =>
    patch({ ...periodSearch(parsePeriodValue(value) ?? { kind: "all" }), range: "all" });
  const today = todayIST();
  const currentMonth = today.slice(0, 7);
  const allMonths = useMemo(() => {
    const dataStart = ledgerStartDate(state, today);
    const through = state.transactions.reduce(
      (latest, tx) => (tx.date > latest ? tx.date : latest),
      today > dataStart ? today : dataStart,
    );
    return monthRange(dataStart.slice(0, 7), through.slice(0, 7));
  }, [state, today]);
  const { years, quarters } = useMemo(() => availablePeriods(allMonths), [allMonths]);
  const selected = useMemo<ReportPeriod>(() => {
    const requested = periodFromSearch({ month: params.month, fy: params.fy });
    return periodIsAvailable(requested, allMonths) ? requested : { kind: "all" };
  }, [params.month, params.fy, allMonths]);
  const period = periodValue(selected);
  const multiMonth = selected.kind === "fy" || selected.kind === "quarter";

  // ← / → step through periods of the same kind (months, financial years or quarters).
  const shortcutValues = useMemo(() => {
    const started = (p: ReportPeriod) => (periodStart(p) ?? "") <= currentMonth;
    if (selected.kind === "fy") return [...years].reverse().filter(started).map(periodValue);
    if (selected.kind === "quarter") return [...quarters].reverse().filter(started).map(periodValue);
    return allMonths.filter((month) => month <= currentMonth);
  }, [selected.kind, years, quarters, allMonths, currentMonth]);
  useMonthShortcuts(shortcutValues, period, setPeriod);

  const months = useMemo(() => periodMonthsWithin(selected, allMonths), [selected, allMonths]);
  const flows = useMemo(() => monthlyFlows(state.transactions, months), [state.transactions, months]);

  // A single month keeps all-time trends for context; a financial year or quarter narrows them.
  const trendMonths = multiMonth ? months : allMonths;
  const trendFlows = useMemo(
    () => monthlyFlows(state.transactions, trendMonths),
    [state.transactions, trendMonths],
  );
  const trendLabel = multiMonth ? periodLabel(selected) : "All time";

  return (
    <>
      <PageHeader
        title="Reports"
        actions={
          <div className="w-60" title="Change period with ← / → when the menu is closed">
            <Select aria-label="Report period" value={period} onValueChange={setPeriod}>
              <option value="all">All time</option>
              <optgroup label="Financial years">
                {years.map((p) => (
                  <option key={periodValue(p)} value={periodValue(p)}>
                    {periodLabel(p)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Quarters">
                {quarters.map((p) => (
                  <option key={periodValue(p)} value={periodValue(p)}>
                    {periodLabel(p)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Months">
                {[...allMonths].reverse().map((month) => (
                  <option key={month} value={month}>
                    {monthLabel(month)}
                  </option>
                ))}
              </optgroup>
            </Select>
          </div>
        }
      />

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
        {tab === "cashflow" && <CashflowTab flows={flows} trendFlows={trendFlows} trendLabel={trendLabel} />}
        {tab === "categories" && <CategoriesTab months={months} />}
        {tab === "accounts" && <AccountsTab months={trendMonths} periodLabel={trendLabel} />}
      </div>
    </>
  );
}
