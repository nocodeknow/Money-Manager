import { expect, it } from "vitest";
import { r2 } from "../lib/format";
import { evaluateAmountExpression } from "../lib/amount-expression";

it("rounds numbers accurately with r2 and guards non-finite or negative-zero outputs", () => {
  expect(r2(1.005)).toBe(1.01);
  expect(r2(-1.005)).toBe(-1.01);
  expect(r2(0.1 + 0.2)).toBe(0.3);
  expect(r2(Number.NaN)).toBe(0);
  expect(r2(Number.POSITIVE_INFINITY)).toBe(0);
  expect(Object.is(r2(-0), 0)).toBe(true);
  expect(Object.is(r2(-0.001), 0)).toBe(true);
});

it("evaluates bounded arithmetic expressions and rejects excessive depth or length", () => {
  expect(evaluateAmountExpression("₹1,000 + 250.50")).toBe(1250.5);
  expect(evaluateAmountExpression("-(10 + 5)")).toBe(-15);
  expect(evaluateAmountExpression("-".repeat(300))).toBeNaN();
  expect(evaluateAmountExpression("(".repeat(40) + "1" + ")".repeat(40))).toBeNaN();
  expect(Object.is(evaluateAmountExpression("0 * -5"), 0)).toBe(true);
});
