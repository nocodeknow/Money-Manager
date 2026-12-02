const ALLOWED_AMOUNT_INPUT = /^[\d.+\-*/()]*$/;
const PLAIN_DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
const ARITHMETIC_OPERATOR = /[+*/()]|(?<=[\d)])-/;
const MAX_EXPR_LENGTH = 256;
const MAX_DEPTH = 32;

export function stripAmountFormatting(value: string): string {
  return value.replace(/[,₹\s]/g, "");
}

export function isAllowedAmountInput(value: string): boolean {
  const clean = stripAmountFormatting(value);
  return ALLOWED_AMOUNT_INPUT.test(clean) && !/\.\d{3}/.test(clean) && !/\d*\.\d*\./.test(clean);
}

export function hasArithmeticOperator(value: string): boolean {
  return ARITHMETIC_OPERATOR.test(stripAmountFormatting(value));
}

export function formatEvaluatedAmount(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/**
 * Evaluates a plain decimal or simple arithmetic expression (+, -, *, /, parentheses).
 * Plain decimals keep their exact precision so schema validation can still reject >2 decimals;
 * arithmetic expressions are rounded to 2 decimal places to avoid floating-point drift.
 */
export function evaluateAmountExpression(value: string): number {
  const clean = stripAmountFormatting(value);
  if (!clean || clean.length > MAX_EXPR_LENGTH) return Number.NaN;
  if (PLAIN_DECIMAL.test(clean)) return Number(clean);

  let pos = 0;

  const parseNumber = (): number => {
    const start = pos;
    let sawDigit = false;
    let sawDot = false;
    while (pos < clean.length) {
      const ch = clean[pos];
      if (ch >= "0" && ch <= "9") {
        sawDigit = true;
        pos++;
      } else if (ch === "." && !sawDot) {
        sawDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (!sawDigit) return Number.NaN;
    return Number(clean.slice(start, pos));
  };

  const parseFactor = (depth: number): number => {
    if (depth > MAX_DEPTH) return Number.NaN;
    const ch = clean[pos];
    if (ch === "-") {
      pos++;
      return -parseFactor(depth + 1);
    }
    if (ch === "(") {
      pos++;
      const inner = parseExpr(depth + 1);
      if (clean[pos] !== ")") return Number.NaN;
      pos++;
      return inner;
    }
    return parseNumber();
  };

  const parseTerm = (depth: number): number => {
    let left = parseFactor(depth);
    while (pos < clean.length && (clean[pos] === "*" || clean[pos] === "/")) {
      const op = clean[pos++];
      const right = parseFactor(depth);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN;
      if (op === "/") {
        if (right === 0) return Number.NaN;
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  };

  const parseExpr = (depth: number): number => {
    let left = parseTerm(depth);
    while (pos < clean.length && (clean[pos] === "+" || clean[pos] === "-")) {
      const op = clean[pos++];
      const right = parseTerm(depth);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const result = parseExpr(0);
  if (pos !== clean.length || !Number.isFinite(result)) return Number.NaN;
  const rounded = Math.round(result * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}
