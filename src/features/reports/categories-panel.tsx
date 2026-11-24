import { ChevronDown, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Card, CardHeader, CategoryChip, EmptyState } from "../../components/ui";
import { inr, pct } from "../../lib/format";
import { categoryTotals, categoryReport, categoryPath } from "../../lib/ledger";
import { useLedgerStore } from "../../store";
import { cn } from "../../utils/cn";

export function CategoriesTab({ months }: { months: string[] }) {
  const { state } = useLedgerStore();
  const { categories, transactions } = state;
  const set = useMemo(() => new Set(months), [months]);
  const exp = useMemo(() => categoryTotals(transactions, "expense", set), [transactions, set]);
  const inc = useMemo(() => categoryTotals(transactions, "income", set), [transactions, set]);
  const [open, setOpen] = useState<Record<string, boolean>>({ exp_food: true });

  const E = useMemo(() => categoryReport(categories, "expense", exp), [exp, categories]);
  const I = useMemo(() => categoryReport(categories, "income", inc), [inc, categories]);

  const topLeaves = E.parents
    .flatMap((x) => x.kids.map((k) => ({ path: categoryPath(k.c.id, categories), v: k.v })))
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);
  const expandable = E.parents.filter(({ p, kids }) => kids.some(({ c }) => c.id !== p.id));
  const allOpen = expandable.every((x) => open[x.p.id]);

  return (
    <div className="grid gap-5 xl:grid-cols-12">
      <Card className="xl:col-span-7">
        <CardHeader
          title="Where your money went"
          action={
            expandable.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setOpen(Object.fromEntries(expandable.map((x) => [x.p.id, !allOpen])))}
              >
                {allOpen ? "Collapse all" : "Expand all"}
              </Button>
            ) : undefined
          }
        />
        <ul className="px-5 pb-4">
          {E.parents.map(({ p, v, kids }) => {
            const hasChildren = kids.some(({ c }) => c.id !== p.id);
            const isOpen = hasChildren && !!open[p.id];
            const Row = hasChildren ? "button" : "div";
            return (
              <li key={p.id} className="border-t border-sand-4 first:border-t-0">
                <Row
                  {...(hasChildren
                    ? {
                        type: "button" as const,
                        "aria-expanded": isOpen,
                        onClick: () => setOpen((o) => ({ ...o, [p.id]: !o[p.id] })),
                      }
                    : {})}
                  className={cn(
                    "grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 py-3 text-left",
                    hasChildren &&
                      "rounded-lg px-2 transition-colors hover:bg-sand-3/60 focus-visible:outline-2 focus-visible:outline-teal-9",
                  )}
                >
                  {!hasChildren ? (
                    <span />
                  ) : isOpen ? (
                    <ChevronDown className="size-4 text-sand-10" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4 text-sand-10" aria-hidden />
                  )}
                  <span className="inline-flex min-w-0 items-center gap-2 truncate text-sm font-medium text-sand-12">
                    <CategoryChip category={p} className="size-6" />
                    {p.name}
                  </span>
                  <span className="text-sm font-semibold text-sand-12 tabular-nums">
                    {inr(v)}{" "}
                    <span className="ml-1 w-10 inline-block text-right text-xs font-normal text-sand-11">
                      {pct(v / E.total)}
                    </span>
                  </span>
                  <span />
                  <span className="col-span-2 h-2 overflow-hidden rounded-full bg-sand-3" aria-hidden>
                    <span
                      className="hatch block h-full rounded-full bg-violet-9"
                      style={{ width: `${(v / E.parents[0].v) * 100}%` }}
                    />
                  </span>
                </Row>
                {isOpen && (
                  <ul className="anim-slide mb-3 ml-7 space-y-2 border-l-2 border-violet-4 pl-4">
                    {kids.map(({ c, v: kv }) => (
                      <li key={c.id}>
                        <div className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="inline-flex min-w-0 items-center gap-2 truncate text-sand-12">
                            <CategoryChip category={c} className="size-5" />
                            {categoryPath(c.id, categories)}
                            {c.id === p.id ? " (direct entries)" : ""}
                          </span>
                          <span className="tabular-nums text-sand-12">
                            {inr(kv)}{" "}
                            <span className="ml-1 inline-block w-10 text-right text-xs text-sand-11">
                              {pct(kv / E.total)}
                            </span>
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sand-3" aria-hidden>
                          <div
                            className="hatch h-full rounded-full bg-violet-8"
                            style={{ width: `${(kv / v) * 100}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
          {E.parents.length === 0 && (
            <li>
              <EmptyState density="compact" title="No expenses in this period." />
            </li>
          )}
        </ul>
      </Card>

      <div className="min-w-0 space-y-5 xl:col-span-5">
        <Card>
          <CardHeader title="Biggest categories" />
          <ol className="space-y-3 px-5 pb-5">
            {topLeaves.length === 0 && (
              <li>
                <EmptyState density="compact" title="No categories in this period." />
              </li>
            )}
            {topLeaves.map((l, i) => (
              <li key={l.path} className="flex items-center gap-3 text-sm">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-violet-3 text-xs font-semibold text-violet-12">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-sand-12">{l.path}</span>
                <span className="font-medium text-sand-12 tabular-nums">{inr(l.v)}</span>
              </li>
            ))}
          </ol>
        </Card>

        <Card>
          <CardHeader title="Where income came from" />
          <ul className="space-y-3.5 px-5 pb-5">
            {I.parents.map(({ p, v, kids }) => (
              <li key={p.id}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="inline-flex items-center gap-2 font-medium text-sand-12">
                    <CategoryChip category={p} className="size-6" />
                    {p.name}
                  </span>
                  <span className="font-semibold text-sand-12 tabular-nums">
                    {inr(v)}{" "}
                    <span className="ml-1 inline-block w-10 text-right text-xs font-normal text-sand-11">
                      {pct(v / I.total)}
                    </span>
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sand-3" aria-hidden>
                  <div
                    className="h-full rounded-full bg-jade-9"
                    style={{ width: `${(v / I.parents[0].v) * 100}%` }}
                  />
                </div>
                {kids.some(({ c }) => c.id !== p.id) && (
                  <p className="mt-1 text-xs text-sand-11">
                    {kids.map((k) => `${categoryPath(k.c.id, categories)} ${inr(k.v)}`).join(" · ")}
                  </p>
                )}
              </li>
            ))}
            {I.parents.length === 0 && (
              <li>
                <EmptyState density="compact" title="No income in this period." />
              </li>
            )}
          </ul>
        </Card>
      </div>
    </div>
  );
}
