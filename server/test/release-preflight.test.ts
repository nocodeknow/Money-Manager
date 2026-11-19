import { expect, it } from "vitest";
import { pendingMigrations } from "../../scripts/release-preflight";
import { entryScript } from "../../scripts/release-smoke";

it("blocks every unapplied SQL migration while ignoring metadata", () => {
  expect(
    pendingMigrations(
      ["0002_next.sql", "meta", "0000_initial.sql", "0001_auth.sql"],
      [{ success: true, results: [{ name: "0000_initial.sql" }] }],
    ),
  ).toEqual(["0001_auth.sql", "0002_next.sql"]);
});
it("accepts a fully migrated database and tolerates additional applied migrations", () => {
  expect(
    pendingMigrations(
      ["0000_initial.sql"],
      [{ success: true, results: [{ name: "0000_initial.sql" }, { name: "0001_future.sql" }] }],
    ),
  ).toEqual([]);
});
it("fails closed on unsuccessful or malformed migration responses", () => {
  for (const result of [[], {}, [{ success: false, results: [] }], [{ success: true, results: [{}] }]])
    expect(() => pendingMigrations([], result)).toThrow();
});
it("extracts the build entry and rejects a missing script", () => {
  expect(entryScript('<script type="module" crossorigin src="/assets/index-abc.js"></script>')).toBe(
    "/assets/index-abc.js",
  );
  expect(() => entryScript("<html>Unavailable</html>")).toThrow();
});
