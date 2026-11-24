import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { inr, inrCompact, monthLabel, monthLabelYear, pct } from "../lib/format";
import type { MonthFlow } from "../lib/ledger";

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceStep(raw: number) {
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const f = raw / pow;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * pow;
}

function niceDomain(min: number, max: number, ticks = 4) {
  const lo = Math.min(0, min);
  const hi = Math.max(max, 1);
  const step = niceStep((hi - lo) / ticks);
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const list: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) list.push(Math.round(v * 100) / 100);
  return { min: start, max: end, ticks: list };
}

/* ───────────── Cash-flow: income vs expenses bars + net savings line ───────────── */

export function CashflowChart({ data, height = 288 }: { data: MonthFlow[]; height?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pid = useId().replace(/:/g, "");
  const w = Math.max(width, 320);
  const m = { top: 26, right: 16, bottom: 34, left: 54 };
  const iw = w - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const dom = useMemo(
    () =>
      niceDomain(
        Math.min(...data.map((d) => d.net), 0),
        Math.max(...data.map((d) => Math.max(d.income, d.expense)), 1),
      ),
    [data],
  );
  const y = (v: number) => m.top + ih - ((v - dom.min) / (dom.max - dom.min)) * ih;
  const band = iw / data.length;
  const barW = Math.max(8, Math.min(30, band * 0.27));
  const showLabels = band >= 84;
  const cx = (i: number) => m.left + band * i + band / 2;
  const netPath = useMemo(() => {
    const yVal = (v: number) => m.top + ih - ((v - dom.min) / (dom.max - dom.min)) * ih;
    const bandW = iw / data.length;
    const cxVal = (i: number) => m.left + bandW * i + bandW / 2;
    return data.map((d, i) => `${i === 0 ? "M" : "L"}${cxVal(i)},${yVal(d.net)}`).join(" ");
  }, [data, iw, ih, dom, m.left, m.top]);
  const h = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-sand-11" aria-hidden>
        <LegendItem label="Income">
          <rect width="14" height="14" rx="3" className="fill-jade-9" />
        </LegendItem>
        <LegendItem label="Expenses (hatched)">
          <rect width="14" height="14" rx="3" fill={`url(#${pid}-hatch)`} />
        </LegendItem>
        <LegendItem label="Net savings">
          <line x1="0" x2="14" y1="7" y2="7" className="stroke-teal-11" strokeWidth="2" />
          <circle cx="7" cy="7" r="3.5" className="fill-surface stroke-teal-11" strokeWidth="2" />
        </LegendItem>
      </div>
      <div ref={ref} className="relative w-full min-w-0">
        {/* Keep the popup outside the scroll container so overflow cannot clip it. */}
        <div className="overflow-x-auto scroll-thin">
          <svg
            width={w}
            height={height}
            role="img"
            aria-label={`Monthly income, expenses and net savings for ${data.length} months`}
            className="block overflow-visible"
          >
            <defs>
              <pattern
                id={`${pid}-hatch`}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" className="fill-violet-9" />
                <line x1="0" y1="0" x2="0" y2="6" stroke="white" strokeOpacity="0.55" strokeWidth="2.4" />
              </pattern>
            </defs>
            {dom.ticks.map((t) => (
              <g key={t}>
                <line
                  x1={m.left}
                  x2={w - m.right}
                  y1={y(t)}
                  y2={y(t)}
                  className={t === 0 ? "stroke-sand-8" : "stroke-sand-5"}
                  strokeDasharray={t === 0 ? undefined : "3 4"}
                />
                <text
                  x={m.left - 10}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-sand-11 text-[11px] tabular-nums"
                >
                  {inrCompact(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => (
              <g key={d.month}>
                {hover === i && (
                  <rect
                    x={m.left + band * i + 2}
                    y={m.top - 6}
                    width={band - 4}
                    height={ih + 6}
                    rx="8"
                    className="fill-sand-3"
                  />
                )}
                <rect
                  x={cx(i) - barW - 2}
                  y={y(d.income)}
                  width={barW}
                  height={Math.max(0, y(0) - y(d.income))}
                  rx="3"
                  className="fill-jade-9"
                />
                <rect
                  x={cx(i) + 2}
                  y={y(d.expense)}
                  width={barW}
                  height={Math.max(0, y(0) - y(d.expense))}
                  rx="3"
                  fill={`url(#${pid}-hatch)`}
                />
                {showLabels && (
                  <>
                    <text
                      x={cx(i) - barW / 2 - 2}
                      y={y(d.income) - 6}
                      textAnchor="middle"
                      className="fill-jade-12 text-[10.5px] font-medium tabular-nums"
                    >
                      {inrCompact(d.income)}
                    </text>
                    <text
                      x={cx(i) + barW / 2 + 2}
                      y={y(d.expense) - 6}
                      textAnchor="middle"
                      className="fill-violet-12 text-[10.5px] font-medium tabular-nums"
                    >
                      {inrCompact(d.expense)}
                    </text>
                  </>
                )}
                <text x={cx(i)} y={height - 12} textAnchor="middle" className="fill-sand-11 text-[12px]">
                  {monthLabelYear(d.month)}
                </text>
              </g>
            ))}
            <path d={netPath} fill="none" className="stroke-teal-11" strokeWidth="2" strokeLinejoin="round" />
            {data.map((d, i) => (
              <circle
                key={d.month}
                cx={cx(i)}
                cy={y(d.net)}
                r="4"
                className="fill-surface stroke-teal-11"
                strokeWidth="2"
              />
            ))}
            {data.map((d, i) => (
              <rect
                key={d.month}
                x={m.left + band * i}
                y={m.top - 6}
                width={band}
                height={ih + 6 + m.bottom}
                fill="transparent"
                tabIndex={0}
                role="img"
                aria-label={`${monthLabel(d.month)}: income ${inr(d.income)}, expenses ${inr(d.expense)}, net savings ${inr(d.net)}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="outline-none focus-visible:stroke-teal-9 focus-visible:[stroke-width:2px]"
              />
            ))}
          </svg>
        </div>
        {h && hover !== null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 w-52 rounded-lg border border-sand-6 bg-surface p-3 text-[13px] shadow-pop"
            style={{
              left: Math.min(Math.max(cx(hover) - 104, 0), Math.max(0, width - 208)),
              bottom: "calc(100% + 8px)",
            }}
          >
            <p className="mb-1.5 font-semibold text-sand-12">{monthLabel(h.month)}</p>
            <TipRow label="Income" value={inr(h.income)} cls="text-jade-11" />
            <TipRow label="Expenses" value={inr(h.expense)} cls="text-violet-11" />
            <TipRow label="Net savings" value={inr(h.net, { sign: true })} cls="text-teal-11" />
            <TipRow
              label="Savings rate"
              value={h.income > 0 ? pct(h.net / h.income) : "—"}
              cls="text-sand-12"
            />
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>Monthly cash flow</caption>
          <thead>
            <tr>
              <th>Month</th>
              <th>Income</th>
              <th>Expenses</th>
              <th>Net savings</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month}>
                <td>{monthLabel(d.month)}</td>
                <td>{inr(d.income)}</td>
                <td>{inr(d.expense)}</td>
                <td>{inr(d.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LegendItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="14" height="14" className="overflow-visible">
        {children}
      </svg>
      {label}
    </span>
  );
}

function TipRow({ label, value, cls }: { label: string; value: string; cls: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-sand-11">{label}</span>
      <span className={`font-medium tabular-nums ${cls}`}>{value}</span>
    </div>
  );
}

/* ───────────── Line chart (net worth over time) ───────────── */

export function LineChart({
  data,
  height = 240,
  label,
}: {
  data: { label: string; value: number; full: string }[];
  height?: number;
  label: string;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pid = useId().replace(/:/g, "");
  const w = Math.max(width, 320);
  const m = { top: 26, right: 28, bottom: 32, left: 58 };
  const iw = w - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const { ticks, dmin, dmax, path, area } = useMemo(() => {
    const vals = data.map((d) => d.value);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = (hi - lo) * 0.25 || hi * 0.1 || 1;
    const computedDom = niceDomain(lo - pad, hi + pad, 4);
    const computedDmin = Math.max(
      0,
      Math.floor((lo - pad) / (computedDom.ticks[1] - computedDom.ticks[0])) *
        (computedDom.ticks[1] - computedDom.ticks[0]),
    );
    const computedTicks = computedDom.ticks.filter((t) => t >= computedDmin);
    const computedDmax = computedDom.max;
    const computedY = (v: number) => m.top + ih - ((v - computedDmin) / (computedDmax - computedDmin)) * ih;
    const computedX = (i: number) => m.left + (data.length === 1 ? iw / 2 : (iw * i) / (data.length - 1));
    const computedPath = data
      .map((d, i) => `${i === 0 ? "M" : "L"}${computedX(i)},${computedY(d.value)}`)
      .join(" ");
    const computedArea = `${computedPath} L${computedX(data.length - 1)},${computedY(computedDmin)} L${computedX(0)},${computedY(computedDmin)} Z`;
    return {
      dom: computedDom,
      ticks: computedTicks,
      dmin: computedDmin,
      dmax: computedDmax,
      path: computedPath,
      area: computedArea,
    };
  }, [data, iw, ih, m.left, m.top]);
  const y = (v: number) => m.top + ih - ((v - dmin) / (dmax - dmin)) * ih;
  const x = (i: number) => m.left + (data.length === 1 ? iw / 2 : (iw * i) / (data.length - 1));

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-x-auto scroll-thin">
      <svg width={w} height={height} role="img" aria-label={label} className="block overflow-visible">
        <defs>
          <linearGradient id={`${pid}-g`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" className="[stop-color:var(--color-teal-9)]" stopOpacity="0.2" />
            <stop offset="1" className="[stop-color:var(--color-teal-9)]" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={m.left}
              x2={w - m.right}
              y1={y(t)}
              y2={y(t)}
              className="stroke-sand-5"
              strokeDasharray="3 4"
            />
            <text
              x={m.left - 10}
              y={y(t)}
              dy="0.32em"
              textAnchor="end"
              className="fill-sand-11 text-[11px] tabular-nums"
            >
              {inrCompact(t)}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${pid}-g)`} />
        <path d={path} fill="none" className="stroke-teal-11" strokeWidth="2.25" strokeLinejoin="round" />
        {data.map((d, i) => (
          <g key={d.label}>
            <circle
              cx={x(i)}
              cy={y(d.value)}
              r={hover === i ? 6 : 4}
              className="fill-surface stroke-teal-11"
              strokeWidth="2"
            />
            <text x={x(i)} y={height - 10} textAnchor="middle" className="fill-sand-11 text-[12px]">
              {d.label}
            </text>
            {(i === 0 || i === data.length - 1 || hover === i) && (
              <text
                x={x(i)}
                y={y(d.value) - 12}
                textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}
                className="fill-teal-12 text-[11px] font-semibold tabular-nums"
              >
                {inr(d.value)}
              </text>
            )}
            <rect
              x={x(i) - iw / (data.length * 2)}
              y={m.top - 6}
              width={iw / data.length}
              height={ih + m.bottom}
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={`${d.full}: net worth ${inr(d.value)}`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              className="outline-none"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
