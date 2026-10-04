import { useMemo } from "react";
import { PageHeader, Select, Tabs } from "../components/ui";
import { AccountsTab } from "../features/reports/accounts-panel";
import { CashflowTab } from "../features/reports/cashflow-panel";
import { CategoriesTab } from "../features/reports/categories-panel";
import { TODAY, monthRange } from "../lib/format";
import { ledgerStartDate, monthlyFlows } from "../lib/ledger";
import { usePageSearch, type RouteParams } from "../navigation";
import { useLedgerStore } from "../store";

type Tab = "cashflow" | "categories" | "accounts";

export default function Reports() {
  const { state } = useLedgerStore();
  const { params, patch } = usePageSearch();
  const tab = params.tab ?? "cashflow";
  const range = params.range ?? "6";
  const setTab = (tab: Tab) => patch({ tab });
  const setRange = (range: RouteParams["range"]) => patch({ range });
  const dataStart = ledgerStartDate(state, TODAY);
  const through = state.transactions.reduce((latest, tx) => (tx.date > latest ? tx.date : latest), dataStart);
  const allMonths = useMemo(
    () => monthRange(dataStart.slice(0, 7), through.slice(0, 7)),
    [dataStart, through],
  );
  const months = useMemo(
    () => (range === "all" ? allMonths : allMonths.slice(-Number(range))),
    [range, allMonths],
  );
  const flows = useMemo(() => monthlyFlows(state.transactions, months), [state.transactions, months]);

  return (
    <>
      <PageHeader
        title="Reports"
        actions={
          <div className="w-44">
            <Select
              aria-label="Report period"
              value={range}
              onValueChange={(value) => setRange(value as RouteParams["range"])}
            >
              <option value="3">Last 3 months</option>
              <option value="6">Last 6 months</option>
              <option value="all">All {allMonths.length} months</option>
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
        {tab === "cashflow" && <CashflowTab flows={flows} />}
        {tab === "categories" && <CategoriesTab months={months} />}
        {tab === "accounts" && <AccountsTab months={months} />}
      </div>
    </>
  );
}
