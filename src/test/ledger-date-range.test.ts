import { expect, it } from "vitest";
import { ledgerDateRange } from "../lib/ledger-date-range";
import { searchSchema } from "../navigation";

it("includes today in seven, fifteen and thirty day presets across month boundaries", () => {
  expect(ledgerDateRange("7", "", "", "2026-10-04")).toEqual(["2026-09-28", "2026-10-04"]);
  expect(ledgerDateRange("15", "", "", "2026-10-04")).toEqual(["2026-09-20", "2026-10-04"]);
  expect(ledgerDateRange("30", "", "", "2026-10-04")).toEqual(["2026-09-05", "2026-10-04"]);
  expect(ledgerDateRange("7", "", "", "2024-03-01")).toEqual(["2024-02-24", "2024-03-01"]);
});

it("preserves inclusive custom endpoints and caps future dates", () => {
  expect(ledgerDateRange("custom", "2026-09-26", "2026-09-26", "2026-10-04")).toEqual([
    "2026-09-26",
    "2026-09-26",
  ]);
  expect(ledgerDateRange("custom", "2026-10-01", "2026-10-09", "2026-10-04")).toEqual([
    "2026-10-01",
    "2026-10-04",
  ]);
});

it("removes date bounds for all time and unsupported presets", () => {
  expect(ledgerDateRange("all", "2026-09-26", "2026-09-26", "2026-10-04")).toEqual(["", ""]);
  expect(ledgerDateRange("90", "", "", "2026-10-04")).toEqual(["", ""]);
});

it("accepts numeric date presets from parsed URL parameters", () => {
  expect(searchSchema.parse({ period: 7 }).period).toBe("7");
  expect(searchSchema.parse({ period: 15 }).period).toBe("15");
  expect(searchSchema.parse({ period: 30 }).period).toBe("30");
  expect(searchSchema.parse({ period: 999 }).period).toBeUndefined();
});
