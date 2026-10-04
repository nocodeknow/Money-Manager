export const MAX_PAISE = 9_000_000_000_000;

/** Reject rounding/data loss at the legacy rupee-to-paise boundary. */
export function toPaise(rupees: number): number {
  // Parse decimal digits; a float tolerance could silently round tiny fractions of a paisa.
  const decimal = String(rupees);
  if (!Number.isFinite(rupees) || !/^-?\d+(\.\d{1,2})?$/.test(decimal)) {
    throw new Error("Money must have at most two decimal places and be within the supported range.");
  }
  const [whole, fraction = ""] = decimal.replace(/^-/, "").split(".");
  const paise = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"))) * (rupees < 0 ? -1 : 1);
  if (!Number.isSafeInteger(paise) || Math.abs(paise) > MAX_PAISE) {
    throw new Error("Money must have at most two decimal places and be within the supported range.");
  }
  return Object.is(paise, -0) ? 0 : paise;
}

export const fromPaise = (paise: number): number => paise / 100;
