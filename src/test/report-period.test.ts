import { describe, expect, it } from "vitest";
import { monthRange } from "../lib/format";
import {
  availablePeriods,
  financialQuarterOf,
  financialYearOf,
  parsePeriodValue,
  periodFromSearch,
  periodIsAvailable,
  periodLabel,
  periodMonths,
  periodMonthsWithin,
  periodSearch,
  periodValue,
  type ReportPeriod,
} from "../lib/report-period";

describe("Indian financial-year periods", () => {
  it("assigns April–March months to the financial year that starts in April", () => {
    expect(financialYearOf("2025-04")).toBe(2025);
    expect(financialYearOf("2026-03")).toBe(2025);
    expect(financialYearOf("2026-01")).toBe(2025);
    expect(financialYearOf("2025-03")).toBe(2024);
    expect(financialYearOf("2025-12")).toBe(2025);
  });

  it("numbers quarters from April (Q1 Apr–Jun … Q4 Jan–Mar)", () => {
    const quarters = monthRange("2025-01", "2025-12").map(financialQuarterOf);
    expect(quarters).toEqual([4, 4, 4, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
  });

  it("expands a financial year and each quarter into calendar months", () => {
    expect(periodMonths({ kind: "fy", startYear: 2025 })).toEqual(monthRange("2025-04", "2026-03"));
    expect(periodMonths({ kind: "quarter", startYear: 2025, quarter: 1 })).toEqual([
      "2025-04",
      "2025-05",
      "2025-06",
    ]);
    expect(periodMonths({ kind: "quarter", startYear: 2025, quarter: 3 })).toEqual([
      "2025-10",
      "2025-11",
      "2025-12",
    ]);
    expect(periodMonths({ kind: "quarter", startYear: 2025, quarter: 4 })).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
    expect(periodMonths({ kind: "month", month: "2025-07" })).toEqual(["2025-07"]);
    expect(periodMonths({ kind: "all" })).toEqual([]);
  });

  it("the four quarters exactly partition their financial year", () => {
    const quarters = ([1, 2, 3, 4] as const).flatMap((quarter) =>
      periodMonths({ kind: "quarter", startYear: 2023, quarter }),
    );
    expect(quarters).toEqual(periodMonths({ kind: "fy", startYear: 2023 }));
  });

  it("labels periods the way Indian statements do", () => {
    expect(periodLabel({ kind: "fy", startYear: 2025 })).toBe("FY 2025-26");
    expect(periodLabel({ kind: "fy", startYear: 1999 })).toBe("FY 1999-00");
    expect(periodLabel({ kind: "quarter", startYear: 2025, quarter: 1 })).toBe(
      "Q1 FY 2025-26 (Apr–Jun 2025)",
    );
    expect(periodLabel({ kind: "quarter", startYear: 2025, quarter: 4 })).toBe(
      "Q4 FY 2025-26 (Jan–Mar 2026)",
    );
    expect(periodLabel({ kind: "all" })).toBe("All time");
  });

  it("only keeps tracked months, so partial years do not average over future or pre-ledger months", () => {
    const tracked = monthRange("2025-06", "2025-12");
    expect(periodMonthsWithin({ kind: "fy", startYear: 2025 }, tracked)).toEqual(tracked);
    expect(periodMonthsWithin({ kind: "quarter", startYear: 2025, quarter: 1 }, tracked)).toEqual([
      "2025-06",
    ]);
    expect(periodMonthsWithin({ kind: "quarter", startYear: 2025, quarter: 4 }, tracked)).toEqual([]);
    expect(periodMonthsWithin({ kind: "all" }, tracked)).toBe(tracked);
    expect(periodIsAvailable({ kind: "quarter", startYear: 2025, quarter: 4 }, tracked)).toBe(false);
    expect(periodIsAvailable({ kind: "fy", startYear: 2025 }, tracked)).toBe(true);
  });

  it("lists overlapping financial years and quarters newest first", () => {
    const { years, quarters } = availablePeriods(monthRange("2025-02", "2025-08"));
    expect(years.map(periodLabel)).toEqual(["FY 2025-26", "FY 2024-25"]);
    expect(quarters.map(periodValue)).toEqual(["fy:2025-26-Q2", "fy:2025-26-Q1", "fy:2024-25-Q4"]);
  });
});

describe("period persistence", () => {
  const cases: ReportPeriod[] = [
    { kind: "all" },
    { kind: "month", month: "2026-02" },
    { kind: "fy", startYear: 2025 },
    { kind: "quarter", startYear: 2025, quarter: 2 },
    { kind: "fy", startYear: 1999 },
  ];

  it("round-trips through picker values and URL search params", () => {
    for (const period of cases) {
      expect(parsePeriodValue(periodValue(period))).toEqual(period);
      expect(periodFromSearch(periodSearch(period))).toEqual(period);
    }
  });

  it("stores months and financial years in separate, mutually exclusive params", () => {
    expect(periodSearch({ kind: "month", month: "2026-02" })).toEqual({ month: "2026-02", fy: undefined });
    expect(periodSearch({ kind: "quarter", startYear: 2025, quarter: 3 })).toEqual({
      month: undefined,
      fy: "2025-26-Q3",
    });
    expect(periodSearch({ kind: "all" })).toEqual({ month: undefined, fy: undefined });
  });

  it("rejects malformed or inconsistent financial years", () => {
    expect(periodFromSearch({ fy: "2025-27" })).toEqual({ kind: "all" });
    expect(periodFromSearch({ fy: "2025-26-Q5" })).toEqual({ kind: "all" });
    expect(periodFromSearch({ fy: "2025-27", month: "2025-05" })).toEqual({
      kind: "month",
      month: "2025-05",
    });
    expect(parsePeriodValue("fy:abc")).toBeNull();
    expect(parsePeriodValue("2025-13")).toBeNull();
    expect(parsePeriodValue("nonsense")).toBeNull();
  });
});
