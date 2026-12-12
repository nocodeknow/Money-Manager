import { describe, expect, it } from "vitest";
import { buildCsv, csvCell, csvMoney, paiseToCsvAmount, transactionsCsv } from "../lib/csv";
import { amountMatchesQuery, categoryScope, normalizeAmountQuery } from "../lib/transaction-search";
import { seedCategories } from "./fixtures/ledger";

describe("CSV builder", () => {
  it("formats integer paise as two-decimal rupees without float drift", () => {
    expect(paiseToCsvAmount(150000)).toBe("1500.00");
    expect(paiseToCsvAmount(1001)).toBe("10.01");
    expect(paiseToCsvAmount(-5)).toBe("-0.05");
    expect(paiseToCsvAmount(0)).toBe("0.00");
    expect(csvMoney(0.1 + 0.2)).toEqual({ paise: 30 });
    expect(() => paiseToCsvAmount(1.5)).toThrow();
  });

  it("quotes commas, quotes and newlines", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line 1\nline 2")).toBe('"line 1\nline 2"');
    expect(csvCell(undefined)).toBe("");
  });

  it("guards text against formula injection but keeps money cells numeric", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+91 refund")).toBe("'+91 refund");
    expect(csvCell("-sum")).toBe("'-sum");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("=a,b")).toBe(`"'=a,b"`);
    expect(csvCell({ paise: -12345 })).toBe("-123.45");
  });

  it("builds CRLF rows with a header", () => {
    expect(buildCsv(["A", "B"], [["1", { paise: 100 }]])).toBe("A,B\r\n1,1.00\r\n");
  });

  it("builds transaction rows with optional running balance", () => {
    const rows = [
      {
        date: "2026-09-26",
        type: "Expense",
        description: "Lunch, with team",
        category: "Daily expenses › Others",
        account: "HDFC",
        amount: -10.01,
        note: "=cmd",
        balance: 19989.99,
      },
    ];
    expect(transactionsCsv(rows)).toBe(
      "Date,Type,Description,Category,Account / counterparty,Amount (INR),Note\r\n" +
        `2026-09-26,Expense,"Lunch, with team",Daily expenses › Others,HDFC,-10.01,'=cmd\r\n`,
    );
    expect(transactionsCsv(rows, { runningBalance: true }).split("\r\n")).toEqual([
      "Date,Type,Description,Category,Account / counterparty,Amount (INR),Note,Running balance (INR)",
      `2026-09-26,Expense,"Lunch, with team",Daily expenses › Others,HDFC,-10.01,'=cmd,19989.99`,
      "",
    ]);
  });
});

describe("transaction search helpers", () => {
  it("normalises separators, currency marks and decimals in amount searches", () => {
    expect(normalizeAmountQuery("₹1,500.00")).toBe("1500.00");
    expect(normalizeAmountQuery("lunch")).toBeNull();
    expect(amountMatchesQuery(1500, "1,500")).toBe(true);
    expect(amountMatchesQuery(1500, "1500.00")).toBe(true);
    expect(amountMatchesQuery(1500, "1500.0")).toBe(true);
    expect(amountMatchesQuery(-1500, "1,500")).toBe(true);
    expect(amountMatchesQuery(1500.5, "1500.50")).toBe(true);
    expect(amountMatchesQuery(1500, "1500.50")).toBe(false);
    expect(amountMatchesQuery(1500, "lunch")).toBe(false);
  });

  it("includes descendants in a category scope", () => {
    expect([...categoryScope("exp_daily", seedCategories)].sort()).toEqual(["exp_daily", "exp_others"]);
    expect([...categoryScope("exp_others", seedCategories)]).toEqual(["exp_others"]);
  });
});
