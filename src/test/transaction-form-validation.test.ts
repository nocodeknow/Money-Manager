import { expect, it } from "vitest";
import { createTransactionSchema, parseAmount } from "../features/transactions/form-schemas";
import { parsePaise } from "../features/transactions/split-schema";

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
