import type { Category } from "../src/types";

export function createCategoryMap(categories: Category[]): Map<string, Category> {
  return new Map(categories.map((category) => [category.id, category]));
}

export function categoryAncestors(
  id: string,
  categories: Category[],
  index?: Map<string, Category>,
): Category[] {
  const catMap = index ?? createCategoryMap(categories);
  const result: Category[] = [];
  const seen = new Set<string>();
  let category = catMap.get(id);
  while (category && !seen.has(category.id)) {
    result.push(category);
    seen.add(category.id);
    category = category.parentId ? catMap.get(category.parentId) : undefined;
  }
  return result;
}

export const categoryIsWithin = (id: string, parentId: string, categories: Category[]) =>
  categoryAncestors(id, categories).some((category) => category.id === parentId);

export const categoryIsArchived = (id: string, categories: Category[]) =>
  categoryAncestors(id, categories).some((category) => category.archived);

export function selectableCategories(
  categories: Category[],
  kind: Category["kind"],
  preserved: ReadonlySet<string> = new Set(),
) {
  const parents = new Set(categories.map((category) => category.parentId));
  return categories.filter(
    (category) =>
      category.kind === kind &&
      (preserved.has(category.id) ||
        (!categoryIsArchived(category.id, categories) && !parents.has(category.id))),
  );
}
