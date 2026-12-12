import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { compareIds } from "../../shared/snapshot";

const ids = [
  "tx_a",
  "tx_B",
  "tx__x",
  "tx_A",
  "tx_b",
  "tx_",
  "tx_a1",
  "tx_a10",
  "tx_a2",
  "tx_-1",
  "tx_Z",
  "tx_é",
  "tx_e",
  "tx_￿",
  "tx_😀",
  "tx_éz",
  "tx_ｱ",
];

it("matches SQLite BINARY collation exactly, including case, punctuation and supplementary Unicode", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE t (id TEXT NOT NULL)");
    const insert = db.prepare("INSERT INTO t (id) VALUES (?)");
    for (const id of ids) insert.run(id);
    const sqlite = db
      .prepare("SELECT id FROM t ORDER BY id")
      .all()
      .map((row) => String(row.id));
    expect([...ids].sort(compareIds)).toEqual(sqlite);
    // localeCompare is a different order for these ids, which is why compareIds exists.
    expect([...ids].sort((a, b) => a.localeCompare(b))).not.toEqual(sqlite);
    // Plain UTF-16 code-unit order puts astral characters before U+FFFF; SQLite does not.
    expect([...ids].sort()).not.toEqual(sqlite);
  } finally {
    db.close();
  }
});

it("is a consistent comparator", () => {
  expect(compareIds("tx_a", "tx_a")).toBe(0);
  expect(compareIds("tx_", "tx_a")).toBe(-1);
  expect(compareIds("tx_a", "tx_")).toBe(1);
  expect(compareIds("tx_B", "tx_a")).toBe(-1);
  expect(compareIds("tx__", "tx_a")).toBe(-1);
  expect(compareIds("tx_B", "tx__")).toBe(-1);
  expect(compareIds("￿", "😀")).toBe(-1);
  for (const a of ids) for (const b of ids) expect(compareIds(a, b)).toBe(-compareIds(b, a) || 0);
});
