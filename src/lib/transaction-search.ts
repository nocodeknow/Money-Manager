import { categoryIsWithin } from "../../shared/categories";
import type { Category, Transaction } from "../types";

/** "₹1,500.00" / "1500" / "1,500" → "1500.00"-comparable digits, or null when not an amount. */
export function normalizeAmountQuery(term: string): string | null {
  const clean = term.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  return /^\d+(\.\d{0,2})?$/.test(clean) || /^\.\d{1,2}$/.test(clean) ? clean : null;
}

/** Match amount searches regardless of thousands separators or trailing decimals. */
export function amountMatchesQuery(amount: number, term: string): boolean {
  const query = normalizeAmountQuery(term);
  if (query === null) return false;
  const abs = Math.abs(amount);
  const fixed = abs.toFixed(2);
  // "1500.0" and "1500.00" match through the fixed form; "1500" also matches the plain form.
  return String(abs).includes(query) || fixed.includes(query);
}

/** The category and every descendant, for matching parent-category filters. */
export function categoryScope(categoryId: string, categories: Category[]): Set<string> {
  return new Set([
    categoryId,
    ...categories
      .filter((category) => categoryIsWithin(category.id, categoryId, categories))
      .map((category) => category.id),
  ]);
}

/** A transaction is in a category when any journal line posts to it or one of its descendants. */
export const transactionInScope = (t: Transaction, scope: ReadonlySet<string>) =>
  t.lines.some((line) => scope.has(line.ledgerId));
