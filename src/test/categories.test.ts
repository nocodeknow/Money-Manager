import { describe, expect, it } from "vitest";
import {
  categoryAncestors,
  categoryIsArchived,
  categoryIsWithin,
  selectableCategories,
} from "../../shared/categories";
import type { Category } from "../types";

const cat = (id: string, parentId: string | null, extra: Partial<Category> = {}): Category => ({
  id,
  name: id,
  parentId,
  kind: id.startsWith("inc_") ? "income" : "expense",
  ...extra,
});

const categories: Category[] = [
  cat("exp_food", null),
  cat("exp_groceries", "exp_food"),
  cat("exp_dining", "exp_food"),
  cat("exp_travel", null, { archived: true }),
  cat("exp_flights", "exp_travel"),
  cat("exp_trains", "exp_travel", { archived: true }),
  cat("exp_misc", null),
  cat("exp_old_leaf", null, { archived: true }),
  cat("inc_salary", null),
  cat("inc_bonus", "inc_salary"),
];

describe("categoryAncestors", () => {
  it("walks from a category to its root", () => {
    expect(categoryAncestors("exp_groceries", categories).map((c) => c.id)).toEqual([
      "exp_groceries",
      "exp_food",
    ]);
    expect(categoryAncestors("missing", categories)).toEqual([]);
    expect(categoryAncestors("exp_orphan", [cat("exp_orphan", "exp_gone")]).map((c) => c.id)).toEqual([
      "exp_orphan",
    ]);
  });

  it("terminates on parent cycles instead of looping forever", () => {
    const cyclic = [cat("exp_a", "exp_b"), cat("exp_b", "exp_c"), cat("exp_c", "exp_a")];
    expect(categoryAncestors("exp_a", cyclic).map((c) => c.id)).toEqual(["exp_a", "exp_b", "exp_c"]);
    expect(categoryAncestors("exp_self", [cat("exp_self", "exp_self")]).map((c) => c.id)).toEqual([
      "exp_self",
    ]);
    expect(categoryIsWithin("exp_a", "exp_c", cyclic)).toBe(true);
    expect(categoryIsWithin("exp_a", "exp_zzz", cyclic)).toBe(false);
    expect(categoryIsArchived("exp_a", cyclic)).toBe(false);
    expect(categoryIsArchived("exp_a", [...cyclic.slice(0, 2), { ...cyclic[2], archived: true }])).toBe(true);
  });
});

describe("categoryIsArchived", () => {
  it("is true when the category or any ancestor is archived", () => {
    expect(categoryIsArchived("exp_trains", categories)).toBe(true);
    expect(categoryIsArchived("exp_flights", categories)).toBe(true);
    expect(categoryIsArchived("exp_travel", categories)).toBe(true);
    expect(categoryIsArchived("exp_groceries", categories)).toBe(false);
    expect(categoryIsArchived("missing", categories)).toBe(false);
  });
});

describe("selectableCategories", () => {
  it("offers only active leaf categories of the requested kind", () => {
    expect(selectableCategories(categories, "expense").map((c) => c.id)).toEqual([
      "exp_groceries",
      "exp_dining",
      "exp_misc",
    ]);
    expect(selectableCategories(categories, "income").map((c) => c.id)).toEqual(["inc_bonus"]);
  });

  it("keeps preserved categories (e.g. the one an existing entry already uses) even if archived or a parent", () => {
    const preserved = new Set(["exp_flights", "exp_food", "inc_bonus"]);
    expect(selectableCategories(categories, "expense", preserved).map((c) => c.id)).toEqual([
      "exp_food",
      "exp_groceries",
      "exp_dining",
      "exp_flights",
      "exp_misc",
    ]);
  });

  it("does not leak categories of the other kind through the preserved set", () => {
    expect(selectableCategories(categories, "income", new Set(["exp_food"])).map((c) => c.id)).toEqual([
      "inc_bonus",
    ]);
  });
});
