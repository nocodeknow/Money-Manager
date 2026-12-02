import { afterEach, expect, it, vi } from "vitest";
import { createTransactionSchema, parseAmount } from "../features/transactions/form-schemas";
import { parsePaise } from "../features/transactions/split-schema";
import { evaluateAmountExpression } from "../lib/amount-expression";

const valid = {
  type: "expense" as const,
  date: "2024-02-29",
  amount: "12.50",
  description: "Test",
  category: "exp_others",
  account: "acc_cash",
  to: "",
  note: "",
};

it.each(["1e3", "0x10", "12abc", "Infinity", "-5", "1.234", "9007199254740991"])(
  "rejects invalid or unsupported amounts at submission: %s",
  (amount) => {
    expect(createTransactionSchema().safeParse({ ...valid, amount }).success).toBe(false);
  },
);

it.each(["2024-02-30", "2024-13-01", "not-a-date"])("rejects invalid dates: %s", (date) => {
  expect(createTransactionSchema().safeParse({ ...valid, date }).success).toBe(false);
});

it.each([
  ["₹1,234.50", 1234.5],
  [".50", 0.5],
  ["12.", 12],
] as const)("accepts consistent decimal amounts in simple and split entries: %s", (amount, value) => {
  expect(parseAmount(amount)).toBe(value);
  expect(parsePaise(amount)).toBe(value * 100);
  expect(createTransactionSchema().safeParse({ ...valid, amount }).success).toBe(true);
});

it.each([
  ["100+50", 150],
  ["200 - 45.5", 154.5],
  ["12*3", 36],
  ["100/4", 25],
  ["(10+20)*2", 60],
  ["0.1+0.2", 0.3],
  ["100/3", 33.33],
] as const)("evaluates simple arithmetic expressions in amount inputs: %s", (amount, value) => {
  expect(parseAmount(amount)).toBe(value);
  expect(parsePaise(amount)).toBe(Math.round(value * 100));
  expect(createTransactionSchema().safeParse({ ...valid, amount }).success).toBe(true);
});

it.each(["10/0", "10++5", "(10+5", "10-20"])(
  "rejects invalid or non-positive arithmetic expressions: %s",
  (amount) => {
    expect(createTransactionSchema().safeParse({ ...valid, amount }).success).toBe(false);
  },
);

afterEach(() => vi.useRealTimers());

it("updates today's validation bound dynamically across midnight IST", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-17T18:29:59.000Z")); // 23:59:59 IST on 2026-10-17
  expect(createTransactionSchema().safeParse({ ...valid, date: "2026-10-18" }).success).toBe(false);
  vi.setSystemTime(new Date("2026-10-17T18:30:01.000Z")); // 00:00:01 IST on 2026-10-18
  expect(createTransactionSchema().safeParse({ ...valid, date: "2026-10-18" }).success).toBe(true);
});

it("caps expression length and recursion depth and normalizes negative zero", () => {
  expect(evaluateAmountExpression("-".repeat(5000))).toBeNaN();
  expect(evaluateAmountExpression("(".repeat(100) + "1" + ")".repeat(100))).toBeNaN();
  expect(Object.is(evaluateAmountExpression("0 * -1"), 0)).toBe(true);
});
