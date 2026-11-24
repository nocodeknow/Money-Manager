import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Plus,
  ReceiptText,
  Search,
  SearchX,
  History,
  ClipboardCopy,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useIsCompactViewport } from "../../hooks/use-media-query";
import { AccountLabel, TransactionMoney, useAccountLabel } from "../../components/txlist";
import { AccountSelect } from "../../components/shared";
import { CounterLedgerLabel } from "../../components/counter-ledger-label";
import {
  Button,
  Card,
  CategoryChip,
  EmptyState,
  Input,
  PageHeader,
  Segmented,
  Switch,
  Th,
  TypeBadge,
} from "../../components/ui";
import { DateRangePicker } from "../../components/ui/date-range-picker";
import { TODAY, addDays, fmtDate, inr } from "../../lib/format";
import { accountLedger, counterLedgerLabel } from "../../lib/account-ledger";
import { categoryPath, effectOn, touches } from "../../lib/ledger";
import { copyLedgerImage } from "../../lib/ledger-image";
import { ledgerDatePresets, ledgerDateRange } from "../../lib/ledger-date-range";
import { usePageSearch } from "../../navigation";
import { useLedgerStore } from "../../store";
import type { TxType } from "../../types";
import { useUI } from "../../ui-context";
import { cn } from "../../utils/cn";
import { TransactionHistoryDialog } from "./transaction-history-dialog";

type SortKey = "date" | "amount";
const PAGE = 25;

export function TransactionList({ ledger = false }: { ledger?: boolean }) {
  const { params, patch } = usePageSearch();
  const [showHistory, setShowHistory] = useState(false);
  const { state } = useLedgerStore();
  const { openTx, openAdd, toast } = useUI();
  const [exporting, setExporting] = useState(false);
  const isCompact = useIsCompactViewport();
  const { transactions, categories, accounts, people } = state;
  const defaultLedger = accounts.find(
    (account) => !account.archived && (account.id === "acc_hdfc" || /\bhdfc\b/i.test(account.name)),
  );
  const ledgerId = params.ledgerId ?? defaultLedger?.id;
  const selected = ledger ? [...accounts, ...people].find((item) => item.id === ledgerId) : undefined;
  const selectedId = selected?.id;
  const selectedPerson = ledger ? people.find((person) => person.id === selectedId) : undefined;
  const personView = !!selectedPerson && params.pov === "person";
  const direction = personView ? -1 : 1;
  const runningBalances = useMemo(
    () =>
      new Map(
        selected
          ? accountLedger(selected, transactions, TODAY).entries.map((entry) => [
              entry.transaction.id,
              entry.balance * direction,
            ])
          : [],
      ),
    [selected, transactions, direction],
  );
  const ledgerAmounts = useMemo(
    () => new Map(selectedId ? transactions.map((t) => [t.id, effectOn(t, selectedId) * direction]) : []),
    [selectedId, transactions, direction],
  );
  const label = useAccountLabel();

  const q = params.q ?? "";
  const type = ledger ? "all" : (params.type ?? "all");
  const showType = type === "all" && !personView;
  const period =
    ledger && ledgerDatePresets.some((preset) => preset.value === params.period)
      ? params.period!
      : ledger
        ? "15"
        : "all";
  const [from, to] = useMemo(
    () => ledgerDateRange(period, params.from ?? "", params.to ?? "", TODAY),
    [period, params.from, params.to],
  );
  const sort = useMemo<{ key: SortKey; dir: "asc" | "desc" }>(
    () => ({
      key: params.sort === "amount" ? "amount" : "date",
      dir: params.order ?? (ledger ? "asc" : "desc"),
    }),
    [params.sort, params.order, ledger],
  );
  const openingBalance = useMemo(
    () =>
      selected
        ? from
          ? accountLedger(selected, transactions, addDays(from, -1)).closingBalance
          : selected.openingBalance
        : undefined,
    [selected, transactions, from],
  );
  const setQ = (q: string) => patch({ q });
  const setType = (type: TxType | "all") => patch({ type });
  const [limit, setLimit] = useState(PAGE);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = transactions.filter((t) => {
      if (ledger && (!selectedId || !touches(t, selectedId))) return false;
      if (ledger && ((from && t.date < from) || (to && t.date > to))) return false;
      if (type !== "all" && t.type !== type) return false;
      if (term) {
        const categoryNames = (t.categoryIds ?? (t.categoryId ? [t.categoryId] : []))
          .map((id) => categoryPath(id, categories))
          .join(" ");
        const hay =
          `${t.description} ${personView ? "" : `${categoryNames} ${label(t)}`} ${t.note ?? ""} ${ledger ? Math.abs(ledgerAmounts.get(t.id) ?? 0) : t.amount}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
    const mul = sort.dir === "asc" ? 1 : -1;
    return list.sort((a, b) =>
      sort.key === "amount"
        ? ((ledger ? (ledgerAmounts.get(a.id) ?? 0) : a.amount) -
            (ledger ? (ledgerAmounts.get(b.id) ?? 0) : b.amount)) *
          mul
        : a.date === b.date
          ? ledger
            ? a.id.localeCompare(b.id) * mul
            : 0
          : (a.date < b.date ? -1 : 1) * mul,
    );
  }, [
    transactions,
    type,
    q,
    sort,
    categories,
    label,
    ledger,
    selectedId,
    ledgerAmounts,
    from,
    to,
    personView,
  ]);

  const active = q || type !== "all" || (ledger && period !== "all");
  const reset = () => {
    patch({
      q: undefined,
      type: undefined,
      ...(ledger ? { period: "all", from: undefined, to: undefined } : {}),
    });
    setLimit(PAGE);
  };
  const toggleSort = (key: SortKey) =>
    patch({ sort: key, order: sort.key === key && sort.dir === "desc" ? "asc" : "desc" });

  const exportImage = async () => {
    if (!selected || openingBalance === undefined || exporting) return;
    setExporting(true);
    try {
      await copyLedgerImage({
        name: selected.name,
        personView,
        period: from || to ? `${from ? fmtDate(from) : "Start"} – ${to ? fmtDate(to) : "Today"}` : "All time",
        search: q,
        openingDate: fmtDate(from || selected.openedOn),
        openingBalance: openingBalance * direction,
        rows: rows.map((transaction) => ({
          date: fmtDate(transaction.date),
          detail: counterLedgerLabel(transaction, selected.id, accounts, people, categories),
          description: transaction.description,
          type: transaction.type[0].toUpperCase() + transaction.type.slice(1),
          amount: ledgerAmounts.get(transaction.id) ?? 0,
          balance: runningBalances.get(transaction.id),
        })),
      });
      toast("Ledger image copied to clipboard.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not copy the ledger image.", "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title={ledger ? "Ledger" : "Transactions"}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {ledger && (
              <Button
                icon={ClipboardCopy}
                disabled={!selected || rows.length === 0 || exporting}
                onClick={() => void exportImage()}
              >
                {exporting ? "Copying…" : "Copy image"}
              </Button>
            )}
            {!ledger && (
              <Button icon={History} onClick={() => setShowHistory(true)}>
                Edit log
              </Button>
            )}
            <Button variant="primary" icon={Plus} onClick={() => openAdd()}>
              Add transaction
            </Button>
          </div>
        }
      />

      {showHistory && <TransactionHistoryDialog onClose={() => setShowHistory(false)} />}
      <Card>
        <div className="space-y-3 border-b border-sand-5 px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 w-full sm:min-w-[16rem] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sand-10"
                aria-hidden
              />
              <Input
                type="search"
                aria-label="Search transactions"
                aria-keyshortcuts="/"
                placeholder={
                  personView
                    ? "Search description or amount"
                    : "Search category, account, description or amount"
                }
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimit(PAGE);
                }}
                className="pl-9"
              />
            </div>
            {ledger ? (
              <div className="w-full sm:w-80">
                <AccountSelect
                  id="ledger-selector"
                  label="Ledger account or person"
                  placeholder="Choose an account or person…"
                  accounts={accounts}
                  people={people}
                  includePeople
                  preservedIds={selectedId ? new Set([selectedId]) : undefined}
                  value={selectedId ?? ""}
                  onChange={(ledgerId) => {
                    patch({
                      ledgerId: ledgerId || undefined,
                      pov: people.some((person) => person.id === ledgerId) ? params.pov : undefined,
                    });
                    setLimit(PAGE);
                  }}
                />
              </div>
            ) : (
              <div className="max-w-full overflow-x-auto scroll-thin">
                <Segmented
                  label="Transaction type"
                  value={type}
                  onChange={(v) => {
                    setType(v);
                    setLimit(PAGE);
                  }}
                  options={[
                    { value: "all", label: "All" },
                    { value: "expense", label: "Expense" },
                    { value: "income", label: "Income" },
                    { value: "transfer", label: "Transfer" },
                    { value: "split", label: "Split" },
                  ]}
                />
              </div>
            )}
            {selectedPerson && (
              <Switch
                label="Person’s view"
                checked={personView}
                onCheckedChange={(checked) => patch({ pov: checked ? "person" : undefined })}
              />
            )}
            {ledger && active && (
              <Button variant="ghost" size="sm" onClick={reset}>
                Clear filters
              </Button>
            )}
          </div>
          {ledger && (
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {ledgerDatePresets.map((preset) => (
                <Button
                  key={preset.value}
                  variant={period === preset.value ? "primary" : "secondary"}
                  aria-pressed={period === preset.value}
                  onClick={() => {
                    patch({
                      period: preset.value,
                      from: preset.value === "custom" ? from || undefined : undefined,
                      to: preset.value === "custom" ? to || undefined : undefined,
                    });
                    setLimit(PAGE);
                  }}
                >
                  {preset.label}
                </Button>
              ))}
              {period === "custom" && (
                <DateRangePicker
                  from={from}
                  to={to}
                  max={TODAY}
                  onChange={(range) => {
                    patch({
                      period: "custom",
                      from: range.from || undefined,
                      to: range.to || undefined,
                    });
                    setLimit(PAGE);
                  }}
                />
              )}
              {selected && openingBalance !== undefined && (
                <div role="status" aria-label="Ledger opening balance" className="ml-auto text-right text-sm">
                  <div className="flex flex-wrap justify-end gap-x-3 gap-y-1">
                    <span className="text-sand-11">
                      Opening balance as on {fmtDate(from || selected.openedOn)}
                    </span>
                    <span className="font-semibold tabular-nums text-sand-12">
                      {inr(openingBalance * direction)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {ledger && !selected ? (
          <EmptyState
            icon={ReceiptText}
            title={params.ledgerId ? "Account or person not found" : "Choose an account or person"}
          />
        ) : transactions.length === 0 ? (
          <EmptyState icon={ReceiptText} title="No transactions yet" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No transactions match these filters"
            action={
              ledger ? (
                <Button size="sm" onClick={reset}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : isCompact ? (
          <>
            <ul aria-label={ledger ? "Ledger" : "Transactions"} className="divide-y divide-sand-4">
              {rows.slice(0, limit).map((t) => {
                const category = categories.find((c) => c.id === t.categoryId);
                const ledgerAmount = ledgerAmounts.get(t.id) ?? 0;
                const runBal = runningBalances.get(t.id);
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => openTx(t.id)}
                      className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors active:bg-sand-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium text-sand-12">
                          {ledger && selectedId ? (
                            personView ? (
                              <span className="truncate">{t.description.trim() || "View entry"}</span>
                            ) : (
                              <span className="truncate">
                                <CounterLedgerLabel transaction={t} selectedId={selectedId} />
                              </span>
                            )
                          ) : (
                            <>
                              {(t.type === "expense" || t.type === "income") && category && (
                                <CategoryChip category={category} className="size-5 shrink-0" />
                              )}
                              <span className="truncate">
                                {t.type === "expense" || t.type === "income" ? (
                                  t.categoryIds && t.categoryIds.length > 1 ? (
                                    "Multiple categories"
                                  ) : (
                                    (category?.name ?? "—")
                                  )
                                ) : (
                                  <AccountLabel tx={t} transactionIcons />
                                )}
                              </span>
                            </>
                          )}
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          {ledger && selected ? (
                            <span
                              className={cn(
                                "text-sm font-semibold whitespace-nowrap tabular-nums",
                                ledgerAmount > 0
                                  ? "text-jade-11"
                                  : ledgerAmount < 0
                                    ? "text-red-11"
                                    : "text-sand-11",
                              )}
                            >
                              {inr(Math.abs(ledgerAmount))}
                            </span>
                          ) : (
                            <TransactionMoney tx={t} compact />
                          )}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-sand-11">
                        <span className="min-w-0 truncate">
                          {fmtDate(t.date)}
                          {!ledger && (t.type === "expense" || t.type === "income") && ` · ${label(t)}`}
                          {!personView && t.description.trim() ? ` · ${t.description}` : ""}
                        </span>
                        {ledger && runBal !== undefined ? (
                          <span
                            className={cn(
                              "shrink-0 font-medium whitespace-nowrap tabular-nums",
                              runBal < 0 ? "text-red-11" : "text-sand-11",
                            )}
                          >
                            Bal {inr(runBal)}
                          </span>
                        ) : (
                          showType && <TypeBadge type={t.type} />
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {rows.length > limit && (
              <div className="border-t border-sand-4 px-4 py-3 text-center">
                <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                  Show more ({rows.length - limit} remaining)
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="relative max-w-full overflow-x-auto scroll-thin">
              <table
                className={cn(
                  "w-full table-fixed text-sm",
                  personView ? "min-w-[640px]" : ledger ? "min-w-[960px]" : "min-w-[760px]",
                )}
              >
                <caption className="sr-only">{ledger ? "Ledger" : "Transactions"}</caption>
                <colgroup>
                  <col className="w-28" />
                  {!personView && <col className={ledger ? "w-[28%]" : "w-[40%]"} />}
                  <col />
                  {showType && <col className="w-26" />}
                  <col className={ledger ? "w-32" : "w-36"} />
                  {ledger && <col className="w-40" />}
                </colgroup>
                <thead>
                  <tr>
                    <Th
                      sort={sort.key === "date" ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                    >
                      <SortBtn
                        label="Date"
                        active={sort.key === "date"}
                        dir={sort.dir}
                        onClick={() => toggleSort("date")}
                      />
                    </Th>
                    {!personView && <Th>Category / account</Th>}
                    <Th>Description</Th>
                    {showType && <Th>Type</Th>}
                    <Th
                      align="right"
                      sort={
                        sort.key === "amount" ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
                      }
                    >
                      <SortBtn
                        label="Amount"
                        active={sort.key === "amount"}
                        dir={sort.dir}
                        onClick={() => toggleSort("amount")}
                        right
                      />
                    </Th>
                    {ledger && <Th align="right">Running balance</Th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-4">
                  {rows.slice(0, limit).map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => openTx(t.id)}
                      className="cursor-pointer transition-colors hover:bg-sand-3/60"
                    >
                      <td className="px-4 py-3 whitespace-nowrap text-sand-11">{fmtDate(t.date)}</td>
                      {!personView && (
                        <td className="max-w-[22rem] px-4 py-3 text-sand-12">
                          <button
                            type="button"
                            aria-label={`Open entry: ${ledger && selectedId ? counterLedgerLabel(t, selectedId, accounts, people, categories) : [t.type === "expense" || t.type === "income" ? (t.categoryIds ?? (t.categoryId ? [t.categoryId] : [])).map((id) => categoryPath(id, categories)).join(" · ") : "", label(t)].filter(Boolean).join(" · ")}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              openTx(t.id);
                            }}
                            className="block max-w-full overflow-hidden text-left font-medium text-sand-12"
                          >
                            {ledger && selectedId ? (
                              <span
                                className="block truncate"
                                title={counterLedgerLabel(t, selectedId, accounts, people, categories)}
                              >
                                <CounterLedgerLabel transaction={t} selectedId={selectedId} />
                              </span>
                            ) : (
                              <span className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                                {(t.type === "expense" || t.type === "income") && (
                                  <span
                                    className="inline-flex shrink-0 items-center gap-1"
                                    title={(t.categoryIds ?? (t.categoryId ? [t.categoryId] : []))
                                      .map((id) => categoryPath(id, categories))
                                      .join(" · ")}
                                  >
                                    {categories.find((category) => category.id === t.categoryId) && (
                                      <CategoryChip
                                        category={categories.find(
                                          (category) => category.id === t.categoryId,
                                        )!}
                                        className="size-6"
                                      />
                                    )}
                                    {t.categoryIds && t.categoryIds.length > 1
                                      ? "Multiple categories"
                                      : (categories.find((category) => category.id === t.categoryId)?.name ??
                                        "—")}
                                  </span>
                                )}
                                {(t.type === "expense" || t.type === "income") && (
                                  <span className="text-sand-8" aria-hidden>
                                    ·
                                  </span>
                                )}
                                <span className="min-w-0 truncate text-sand-12" title={label(t)}>
                                  <AccountLabel tx={t} transactionIcons />
                                </span>
                              </span>
                            )}
                          </button>
                        </td>
                      )}
                      <td className="max-w-[20rem] px-4 py-3">
                        {t.description.trim() || personView ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openTx(t.id);
                            }}
                            className="block max-w-full truncate text-left text-sand-11 hover:underline"
                          >
                            {t.description.trim() || "View entry"}
                          </button>
                        ) : (
                          <span className="text-sand-10">—</span>
                        )}
                      </td>
                      {showType && (
                        <td className="px-4 py-3">
                          <TypeBadge type={t.type} />
                        </td>
                      )}
                      <td className="px-4 py-3 text-right">
                        {ledger && selected ? (
                          <span
                            className={cn(
                              "font-medium whitespace-nowrap tabular-nums",
                              (ledgerAmounts.get(t.id) ?? 0) > 0
                                ? "text-jade-11"
                                : (ledgerAmounts.get(t.id) ?? 0) < 0
                                  ? "text-red-11"
                                  : "text-sand-11",
                            )}
                            title={
                              personView
                                ? "Green increases their balance; red reduces it."
                                : selected.id.startsWith("per_")
                                  ? "Green moves toward them owing you more; red moves toward you owing them more."
                                  : "Green is money in; red is money out."
                            }
                          >
                            {inr(Math.abs(ledgerAmounts.get(t.id) ?? 0))}
                          </span>
                        ) : (
                          <TransactionMoney tx={t} compact />
                        )}
                      </td>
                      {ledger && (
                        <td className="px-4 py-3 text-right font-medium whitespace-nowrap text-sand-12 tabular-nums">
                          {runningBalances.has(t.id) ? inr(runningBalances.get(t.id)!) : "—"}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-sand-5 bg-sand-2 px-5 py-3 text-[13px] text-sand-11">
              <span>
                Showing {Math.min(limit, rows.length)} of {rows.length}
                {active ? " matching" : ""}
              </span>
              {rows.length > limit && (
                <Button size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                  Show {Math.min(PAGE, rows.length - limit)} more
                </Button>
              )}
            </div>
          </>
        )}
      </Card>
    </>
  );
}

function SortBtn({
  label,
  active,
  dir,
  onClick,
  right,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
  right?: boolean;
}) {
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Sort by ${label.toLowerCase()}${active ? `, currently ${dir === "asc" ? "ascending" : "descending"}` : ""}`}
      className={cn(
        "inline-flex items-center gap-1 uppercase hover:text-sand-12",
        active && "text-sand-12",
        right && "flex-row-reverse",
      )}
    >
      {label}
      <Icon className="size-3" aria-hidden />
    </button>
  );
}
