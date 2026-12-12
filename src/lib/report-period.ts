import { monthLabel, monthRange } from "./format";

/**
 * Report periods: a single month, an Indian financial year (April–March) or one of its quarters.
 * Q1 = Apr–Jun, Q2 = Jul–Sep, Q3 = Oct–Dec, Q4 = Jan–Mar of the following calendar year.
 */
export type ReportPeriod =
  | { kind: "all" }
  | { kind: "month"; month: string }
  | { kind: "fy"; startYear: number }
  | { kind: "quarter"; startYear: number; quarter: 1 | 2 | 3 | 4 };

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** `2025-26` or `2025-26-Q1`, as stored in the `fy` search param. */
const FY = /^(\d{4})-(\d{2})(?:-Q([1-4]))?$/;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

/** Financial year (by its starting calendar year) that contains a `YYYY-MM` month. */
export function financialYearOf(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}

/** Financial-year quarter (1–4) that contains a `YYYY-MM` month. */
export function financialQuarterOf(month: string): 1 | 2 | 3 | 4 {
  const m = Number(month.slice(5, 7));
  return (Math.floor(((m + 8) % 12) / 3) + 1) as 1 | 2 | 3 | 4;
}

const fyKey = (startYear: number) => `${startYear}-${pad((startYear + 1) % 100)}`;

/** Every calendar month in the period, oldest first. `all` has no intrinsic months. */
export function periodMonths(period: ReportPeriod): string[] {
  if (period.kind === "all") return [];
  if (period.kind === "month") return [period.month];
  const y = period.startYear;
  if (period.kind === "fy") return monthRange(`${y}-04`, `${y + 1}-03`);
  const startMonth = 4 + (period.quarter - 1) * 3; // 4, 7, 10, 13
  const startYear = startMonth > 12 ? y + 1 : y;
  const start = ((startMonth - 1) % 12) + 1;
  return monthRange(`${startYear}-${pad(start)}`, `${startYear}-${pad(start + 2)}`);
}

/** Months of the period that fall within `available` (the tracked months), keeping their order. */
export function periodMonthsWithin(period: ReportPeriod, available: string[]): string[] {
  if (period.kind === "all") return available;
  const wanted = new Set(periodMonths(period));
  return available.filter((month) => wanted.has(month));
}

/** Stable string used as the period picker value. */
export function periodValue(period: ReportPeriod): string {
  if (period.kind === "all") return "all";
  if (period.kind === "month") return period.month;
  if (period.kind === "fy") return `fy:${fyKey(period.startYear)}`;
  return `fy:${fyKey(period.startYear)}-Q${period.quarter}`;
}

function parseFy(value: string): ReportPeriod | null {
  const match = FY.exec(value);
  if (!match) return null;
  const startYear = Number(match[1]);
  if (Number(match[2]) !== (startYear + 1) % 100) return null;
  if (!match[3]) return { kind: "fy", startYear };
  return { kind: "quarter", startYear, quarter: Number(match[3]) as 1 | 2 | 3 | 4 };
}

/** Inverse of `periodValue`; returns null for anything malformed. */
export function parsePeriodValue(value: string): ReportPeriod | null {
  if (value === "all") return { kind: "all" };
  if (MONTH.test(value)) return { kind: "month", month: value };
  if (value.startsWith("fy:")) return parseFy(value.slice(3));
  return null;
}

/** Read the period from URL search params (`month=YYYY-MM` or `fy=2025-26[-Qn]`). */
export function periodFromSearch(search: { month?: string; fy?: string }): ReportPeriod {
  if (search.fy) {
    const fy = parseFy(search.fy);
    if (fy) return fy;
  }
  if (search.month && MONTH.test(search.month)) return { kind: "month", month: search.month };
  return { kind: "all" };
}

/** URL search params for a period; clears whichever key does not apply. */
export function periodSearch(period: ReportPeriod): { month?: string; fy?: string } {
  if (period.kind === "all") return { month: undefined, fy: undefined };
  if (period.kind === "month") return { month: period.month, fy: undefined };
  return { month: undefined, fy: periodValue(period).slice(3) };
}

export function periodLabel(period: ReportPeriod): string {
  if (period.kind === "all") return "All time";
  if (period.kind === "month") return monthLabel(period.month);
  const fy = `FY ${fyKey(period.startYear)}`;
  if (period.kind === "fy") return fy;
  const months = periodMonths(period);
  const first = SHORT_MONTHS[Number(months[0].slice(5, 7)) - 1];
  const last = SHORT_MONTHS[Number(months[2].slice(5, 7)) - 1];
  return `Q${period.quarter} ${fy} (${first}–${last} ${months[2].slice(0, 4)})`;
}

/** Financial years and quarters that overlap the tracked months, newest first. */
export function availablePeriods(months: string[]) {
  const years: ReportPeriod[] = [];
  const quarters: ReportPeriod[] = [];
  const seenYears = new Set<number>();
  const seenQuarters = new Set<string>();
  for (const month of months) {
    const startYear = financialYearOf(month);
    if (!seenYears.has(startYear)) {
      seenYears.add(startYear);
      years.push({ kind: "fy", startYear });
    }
    const quarter = financialQuarterOf(month);
    const key = `${startYear}-${quarter}`;
    if (!seenQuarters.has(key)) {
      seenQuarters.add(key);
      quarters.push({ kind: "quarter", startYear, quarter });
    }
  }
  return { years: years.reverse(), quarters: quarters.reverse() };
}

/** Is the period selectable given the tracked months? */
export function periodIsAvailable(period: ReportPeriod, months: string[]): boolean {
  return period.kind === "all" || periodMonthsWithin(period, months).length > 0;
}

/** First calendar month of the period (for ordering and "is it in the future" checks). */
export function periodStart(period: ReportPeriod): string | null {
  return periodMonths(period)[0] ?? null;
}
