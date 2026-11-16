import { env } from "./runtime";
import { describe, expect, it } from "vitest";
import { fixture as dataset } from "../../src/test/fixtures/ledger";
import { seedAccounts, seedCategories, seedPeople, seedTransactions } from "../../src/test/fixtures/ledger";
import { balancesAsOf, categoryTotals, monthlyFlows, netWorthAsOf } from "../../src/lib/ledger";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { toPaise } from "../db/money";
import { loadSnapshot } from "../db/repository";
import { normalizeSnapshot, type LedgerSnapshot } from "../db/snapshot";
import { saveTransaction } from "../api/ledger";

const fixture: LedgerSnapshot = {
  accounts: [
    { id: "acc_cash", name: "Cash", kind: "cash", openingBalance: 100, openedOn: "2026-04-01" },
    { id: "acc_bank", name: "Bank", kind: "bank", openingBalance: 0, openedOn: "2026-04-01" },
  ],
  people: [{ id: "per_friend", name: "Friend", openingBalance: -10, openedOn: "2026-04-01" }],
  categories: [
    { id: "exp_food", name: "Food", kind: "expense", parentId: null },
    { id: "inc_salary", name: "Salary", kind: "income", parentId: null },
  ],
  transactions: [
    {
      id: "tx_test",
      date: "2026-04-02",
      type: "expense",
      description: "Lunch",
      amount: 10.01,
      accountId: "acc_cash",
      categoryId: "exp_food",
      source: "manual",
      lines: [
        { ledgerId: "exp_food", debit: 10.01, credit: 0 },
        { ledgerId: "acc_cash", debit: 0, credit: 10.01 },
      ],
    },
  ],
};

function createHeader(id: string, type = "expense", date = "2026-04-02") {
  return env.DB.prepare(
    "INSERT INTO transactions (id,date,type,description,source,account_id) VALUES (?,?,?,'Test','manual','acc_cash')",
  ).bind(id, date, type);
}

function createLine(id: string, position: number, ledgerId: string, debit: number, credit: number) {
  return env.DB.prepare("INSERT INTO journal_lines VALUES (?,?,?,?,?)").bind(
    id,
    position,
    ledgerId,
    debit,
    credit,
  );
}

function post(id: string) {
  return env.DB.prepare("UPDATE transactions SET posted = 1 WHERE id = ?").bind(id);
}

describe("local SQLite ledger foundation", () => {
  it("keeps SQLite's date and binary ID order when imported IDs contain Unicode", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    for (const suffix of ["a", "\uE000", "😀", "\uFFFF", "𐀀"]) {
      await saveTransaction(
        env.DB,
        {
          id: `tx_unicode_${suffix}`,
          date: "2026-04-02",
          type: "expense",
          description: suffix,
          accountId: "acc_cash",
          lines: [
            { ledgerId: "exp_food", debit: 1, credit: 0 },
            { ledgerId: "acc_cash", debit: 0, credit: 1 },
          ],
        },
        "create",
      );
    }
    const ordered = await env.DB.prepare(
      "SELECT id FROM transactions WHERE posted=1 ORDER BY date DESC,id DESC",
    ).all<{ id: string }>();
    expect((await loadSnapshot(env.DB)).transactions.map((tx) => tx.id)).toEqual(
      ordered.results.map((tx) => tx.id),
    );
  });

  it("keeps bindings isolated when repeated SQL is executed through different statements", async () => {
    const first = env.DB.prepare("SELECT ? AS value").bind("first");
    const second = env.DB.prepare("SELECT ? AS value").bind("second");
    expect(await first.first("value")).toBe("first");
    expect(await second.all()).toMatchObject({ results: [{ value: "second" }] });
    expect(await first.first("value")).toBe("first");
    expect(await env.DB.prepare("SELECT ? AS value").bind(null).first("value")).toBeNull();
    // Prepared readers must observe a table rebuilt by a migration, rather than stale data.
    await env.DB.exec("CREATE TABLE cache_probe(value TEXT); INSERT INTO cache_probe VALUES('old')");
    expect(await env.DB.prepare("SELECT value FROM cache_probe").first("value")).toBe("old");
    await env.DB.exec(
      "DROP TABLE cache_probe; CREATE TABLE cache_probe(value TEXT); INSERT INTO cache_probe VALUES('new')",
    );
    expect(await env.DB.prepare("SELECT value FROM cache_probe").first("value")).toBe("new");
  });

  it("preserves 100-line splits across packed groups, deletes and rowid compaction", async () => {
    const input: LedgerSnapshot = {
      accounts: fixture.accounts,
      people: [],
      categories: Array.from({ length: 99 }, (_, i) => ({
        id: `exp_group_${i}`,
        name: `Expense ${i}`,
        kind: "expense",
        parentId: null,
      })),
      transactions: Array.from({ length: 40 }, (_, i) => ({
        id: `tx_group_${i}`,
        date: `2026-04-${String((i % 9) + 2).padStart(2, "0")}`,
        type: "split",
        description: `Expense ${i} '\n₹`,
        amount: 99.99,
        accountId: "acc_cash",
        source: "manual",
        lines: [
          { ledgerId: "acc_cash", debit: 0, credit: 99.99 },
          ...Array.from({ length: 99 }, (_, j) => ({ ledgerId: `exp_group_${j}`, debit: 1.01, credit: 0 })),
        ],
      })),
    };
    await bootstrapLocalDatabase(env.DB, input);
    await env.DB.prepare("DELETE FROM transactions WHERE id IN ('tx_group_2','tx_group_19')").run();
    input.transactions = input.transactions.filter((tx) => !["tx_group_2", "tx_group_19"].includes(tx.id));
    const expected = normalizeSnapshot(input);
    expect(await loadSnapshot(env.DB)).toEqual(expected);
    env.DB.connection.exec("VACUUM; PRAGMA reverse_unordered_selects = ON;");
    expect(await loadSnapshot(env.DB)).toEqual(expected);
    expect((await loadSnapshot(env.DB, "tx_group_1")).transactions).toEqual(
      expected.transactions.filter((tx) => tx.id === "tx_group_1"),
    );
    expect((await loadSnapshot(env.DB, "tx_missing")).transactions).toEqual([]);
  });

  it("migrates every record and preserves the existing frontend balances and reports", async () => {
    expect(await bootstrapLocalDatabase(env.DB, dataset)).toBe("seeded");
    const snapshot = await loadSnapshot(env.DB);
    const baseline = {
      accounts: seedAccounts,
      people: seedPeople,
      categories: seedCategories,
      transactions: seedTransactions,
    };
    expect(snapshot).toEqual(normalizeSnapshot(baseline));
    expect(snapshot.transactions.filter((tx) => tx.type === "split")).toHaveLength(1);
    expect(snapshot.categories).toHaveLength(3);
    const months = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"];
    for (const date of [
      "2026-03-31",
      "2026-04-01",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
      "2026-07-31",
      "2026-08-31",
      "2026-09-28",
      "2026-10-03",
    ]) {
      expect(balancesAsOf(snapshot.accounts, snapshot.people, snapshot.transactions, date)).toEqual(
        balancesAsOf(seedAccounts, seedPeople, seedTransactions, date),
      );
      expect(netWorthAsOf(snapshot.accounts, snapshot.people, snapshot.transactions, date)).toEqual(
        netWorthAsOf(seedAccounts, seedPeople, seedTransactions, date),
      );
    }
    expect(monthlyFlows(snapshot.transactions, months)).toEqual(monthlyFlows(seedTransactions, months));
    for (const kind of ["expense", "income"] as const) {
      expect(categoryTotals(snapshot.transactions, kind, new Set(months))).toEqual(
        categoryTotals(seedTransactions, kind, new Set(months)),
      );
    }
    expect(await env.DB.prepare("PRAGMA foreign_key_check").all()).toMatchObject({ results: [] });
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS count FROM transactions WHERE posted = 0").first("count"),
    ).toBe(0);
    expect(await bootstrapLocalDatabase(env.DB, dataset)).toBe("unchanged");
  });

  it("rejects an unbalanced entry and rolls back every statement in its SQLite batch", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    await expect(
      env.DB.batch([
        createHeader("tx_bad"),
        createLine("tx_bad", 0, "exp_food", 1001, 0),
        createLine("tx_bad", 1, "acc_cash", 0, 1000),
        post("tx_bad"),
      ]),
    ).rejects.toThrow("must balance");
    expect(await env.DB.prepare("SELECT id FROM transactions WHERE id = 'tx_bad'").first()).toBeNull();
    expect(
      await env.DB.prepare("SELECT * FROM journal_lines WHERE transaction_id = 'tx_bad'").all(),
    ).toMatchObject({ results: [] });
    expect((await loadSnapshot(env.DB)).transactions).toHaveLength(1);
  });

  it("rolls back a failed edit without losing the original transaction", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    const before = await loadSnapshot(env.DB);
    await expect(
      env.DB.batch([
        env.DB.prepare("UPDATE transactions SET posted = 0, description = 'Changed' WHERE id = 'tx_test'"),
        env.DB.prepare("DELETE FROM journal_lines WHERE transaction_id = 'tx_test'"),
        createLine("tx_test", 0, "exp_food", 2000, 0),
        createLine("tx_test", 1, "acc_cash", 0, 1000),
        post("tx_test"),
      ]),
    ).rejects.toThrow("must balance");
    expect(await loadSnapshot(env.DB)).toEqual(before);
  });

  it("guards posted entries, supports atomic edits, and cascades hard deletion", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    await expect(
      env.DB.prepare(
        "UPDATE journal_lines SET debit_paise = 2000 WHERE transaction_id = 'tx_test' AND position = 0",
      ).run(),
    ).rejects.toThrow("cannot change directly");
    await expect(
      env.DB.prepare("DELETE FROM journal_lines WHERE transaction_id = 'tx_test'").run(),
    ).rejects.toThrow("cannot change directly");
    await expect(
      env.DB.prepare("UPDATE transactions SET date = '2026-05-01' WHERE id = 'tx_test'").run(),
    ).rejects.toThrow("atomic");
    await env.DB.batch([
      env.DB.prepare("UPDATE transactions SET posted = 0 WHERE id = 'tx_test'"),
      env.DB.prepare("DELETE FROM journal_lines WHERE transaction_id = 'tx_test'"),
      createLine("tx_test", 0, "exp_food", 2002, 0),
      createLine("tx_test", 1, "acc_cash", 0, 2002),
      post("tx_test"),
    ]);
    expect((await loadSnapshot(env.DB)).transactions[0].amount).toBe(20.02);
    await env.DB.prepare("DELETE FROM transactions WHERE id = 'tx_test'").run();
    expect((await loadSnapshot(env.DB)).transactions).toHaveLength(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS count FROM journal_lines").first("count")).toBe(0);
  });

  it("rejects broken foreign keys, duplicate allocations, and fractional paise", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    for (const [ledgerId, debit] of [
      ["exp_missing", 1000],
      ["exp_food", 1000.5],
    ] as const) {
      await expect(
        env.DB.batch([createHeader("tx_invalid"), createLine("tx_invalid", 0, ledgerId, debit, 0)]),
      ).rejects.toThrow();
      expect(await env.DB.prepare("SELECT id FROM transactions WHERE id = 'tx_invalid'").first()).toBeNull();
    }
    await expect(
      env.DB.batch([
        createHeader("tx_duplicate"),
        createLine("tx_duplicate", 0, "exp_food", 1000, 0),
        createLine("tx_duplicate", 1, "exp_food", 1000, 0),
      ]),
    ).rejects.toThrow("UNIQUE");
  });

  it("rejects wrong category direction, invalid type semantics and noncontiguous lines", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    await expect(
      env.DB.batch([
        createHeader("tx_direction"),
        createLine("tx_direction", 0, "acc_cash", 1000, 0),
        createLine("tx_direction", 1, "exp_food", 0, 1000),
        post("tx_direction"),
      ]),
    ).rejects.toThrow("wrong direction");
    await expect(
      env.DB.batch([
        createHeader("tx_type", "income"),
        createLine("tx_type", 0, "exp_food", 1000, 0),
        createLine("tx_type", 1, "acc_cash", 0, 1000),
        post("tx_type"),
      ]),
    ).rejects.toThrow("invalid accounts");
    await expect(
      env.DB.batch([
        createHeader("tx_positions"),
        createLine("tx_positions", 1, "exp_food", 1000, 0),
        createLine("tx_positions", 2, "acc_cash", 0, 1000),
        post("tx_positions"),
      ]),
    ).rejects.toThrow("contiguous");
  });

  it("excludes drafts and accepts valid leap days while rejecting impossible dates", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    await createHeader("tx_draft", "expense", "2024-02-29").run();
    expect((await loadSnapshot(env.DB)).transactions).toHaveLength(1);
    for (const date of ["2026-02-29", "2026-04-31", "2026-13-01", "2026-00-01", "0000-01-01"]) {
      await expect(createHeader("tx_bad_date", "expense", date).run()).rejects.toThrow("transaction_date");
    }
  });

  it("enforces category hierarchy and preserves archive/opening balance values", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    await expect(
      env.DB.prepare(
        "INSERT INTO ledgers (id,kind,name,parent_id,sort_order) VALUES ('exp_child','expense','Child','exp_food',5)",
      ).run(),
    ).rejects.toThrow("entries cannot become a parent");
    await env.DB.prepare(
      "INSERT INTO ledgers (id,kind,name,sort_order) VALUES ('exp_group','expense','Group',5)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO ledgers (id,kind,name,parent_id,sort_order) VALUES ('exp_child','expense','Child','exp_group',6)",
    ).run();
    await expect(
      env.DB.prepare("UPDATE ledgers SET parent_id = 'exp_child' WHERE id = 'exp_group'").run(),
    ).rejects.toThrow("cycle");
    await createHeader("tx_parent_category").run();
    await createLine("tx_parent_category", 0, "exp_group", 100, 0).run();
    await createLine("tx_parent_category", 1, "acc_cash", 0, 100).run();
    await expect(
      env.DB.prepare("UPDATE transactions SET posted = 1 WHERE id = 'tx_parent_category'").run(),
    ).rejects.toThrow("Only leaf categories");

    await expect(
      env.DB.prepare("UPDATE ledgers SET parent_id = 'inc_salary' WHERE id = 'exp_food'").run(),
    ).rejects.toThrow("same kind");
    await expect(
      env.DB.prepare("UPDATE ledgers SET kind = 'income' WHERE id = 'exp_food'").run(),
    ).rejects.toThrow("cannot change");
    await expect(env.DB.prepare("DELETE FROM ledgers WHERE id = 'acc_cash'").run()).rejects.toThrow(
      "FOREIGN KEY",
    );
    await env.DB.prepare(
      "UPDATE ledgers SET archived = 1, opening_balance_paise = -1234 WHERE id = 'acc_bank'",
    ).run();
    expect(
      (await loadSnapshot(env.DB)).accounts.find((account) => account.id === "acc_bank")?.openingBalance,
    ).toBe(-12.34);
    expect(await env.DB.prepare("SELECT archived FROM ledgers WHERE id = 'acc_bank'").first("archived")).toBe(
      1,
    );
    expect((await loadSnapshot(env.DB)).accounts.find((account) => account.id === "acc_bank")?.archived).toBe(
      true,
    );
  });

  it("never overwrites a changed or nonempty database on bootstrap reruns", async () => {
    await bootstrapLocalDatabase(env.DB, fixture);
    expect(await bootstrapLocalDatabase(env.DB, fixture)).toBe("unchanged");
    await env.DB.prepare("UPDATE ledgers SET name = 'Changed' WHERE id = 'acc_cash'").run();
    await expect(bootstrapLocalDatabase(env.DB, fixture)).rejects.toThrow("changed since seeding");
    await env.DB.prepare("DELETE FROM bootstrap").run();
    await expect(bootstrapLocalDatabase(env.DB, fixture)).rejects.toThrow("empty ledger");
  });

  it("binds descriptive text instead of treating it as SQL", async () => {
    const input = structuredClone(fixture);
    input.transactions[0].description = "Dinner'); DROP TABLE ledgers; --\n₹";
    await bootstrapLocalDatabase(env.DB, input);
    expect((await loadSnapshot(env.DB)).transactions[0].description).toBe(input.transactions[0].description);
    expect((await loadSnapshot(env.DB)).accounts).toHaveLength(2);
  });

  it("validates snapshot amounts, IDs, dates and hierarchy before any write", async () => {
    for (const amount of [NaN, Infinity, 0.001, 0.000000000001, 90_000_000_000.01])
      expect(() => toPaise(amount)).toThrow();
    expect(toPaise(0.29)).toBe(29);
    expect(toPaise(-12.34)).toBe(-1234);
    const input = structuredClone(fixture);
    input.transactions[0].lines[0].debit = 10.02;
    await expect(bootstrapLocalDatabase(env.DB, input)).rejects.toThrow("balance");
    expect((await loadSnapshot(env.DB)).accounts).toHaveLength(0);
    const badDate = structuredClone(fixture);
    badDate.transactions[0].date = "2026-02-29";
    expect(() => normalizeSnapshot(badDate)).toThrow("calendar date");
    const cycle = structuredClone(fixture);
    cycle.categories[0].parentId = "exp_food";
    expect(() => normalizeSnapshot(cycle)).toThrow("cycle");
  });
});
