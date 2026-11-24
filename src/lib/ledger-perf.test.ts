import { describe, expect, it } from "vitest";
import { categoryAncestors, createCategoryMap } from "../../shared/categories";
import { buildCategoryPathMap, categoryPath } from "./ledger";
import { seedCategories } from "../test/fixtures/ledger";

describe("ledger performance optimizations", () => {
  it("categoryAncestors returns identical results with and without index", () => {
    const unindexed = categoryAncestors("exp_others", seedCategories);
    const index = createCategoryMap(seedCategories);
    const indexed = categoryAncestors("exp_others", seedCategories, index);

    expect(indexed).toEqual(unindexed);
    expect(indexed.map((c) => c.name)).toEqual(["Others", "Daily expenses"]);
  });

  it("buildCategoryPathMap precomputes all category paths correctly", () => {
    const pathMap = buildCategoryPathMap(seedCategories);

    expect(pathMap.get("exp_others")).toBe("Daily expenses › Others");
    expect(pathMap.get("exp_daily")).toBe("Daily expenses");
    expect(pathMap.get("inc_earnings")).toBe("Earnings");

    for (const cat of seedCategories) {
      expect(pathMap.get(cat.id)).toBe(categoryPath(cat.id, seedCategories));
    }
  });

  it("handles missing or undefined category id gracefully", () => {
    expect(categoryPath(undefined, seedCategories)).toBe("—");
    expect(categoryPath("unknown_cat", seedCategories)).toBe("unknown_cat");
  });
});
