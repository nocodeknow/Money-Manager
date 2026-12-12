import { z } from "zod/v4";
import { MAX_PAISE } from "../../../shared/money";
import { evaluateAmountExpression, stripAmountFormatting } from "../../lib/amount-expression";
import { todayIST } from "../../lib/format";

/** Parse decimal or simple arithmetic input directly into paise. */
export function parsePaise(value: string): number | null {
  const clean = stripAmountFormatting(value);
  if (/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(clean)) {
    const [whole, fraction = ""] = clean.split(".");
    const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    return Number.isSafeInteger(result) && result > 0 ? result : null;
  }
  if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean)) return null;
  const evaluated = evaluateAmountExpression(clean);
  if (!Number.isFinite(evaluated) || evaluated <= 0) return null;
  const result = Math.round(evaluated * 100);
  return Number.isSafeInteger(result) && result > 0 ? result : null;
}
const row = z.object({ ledgerId: z.string(), amount: z.string() });
export const splitSchema = (fromIds: Set<string>, toIds: Set<string>, allowTransfer = false) =>
  z
    .object({
      date: z.string(),
      description: z.string().trim().max(500),
      note: z.string().max(4000, "Keep notes under 4,000 characters."),
      from: z.array(row).min(1),
      to: z.array(row).min(1),
    })
    .superRefine((values, ctx) => {
      const error = (path: (string | number)[], message: string) =>
        ctx.addIssue({ code: "custom", path, message });
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(values.date) ||
        Number.isNaN(Date.parse(values.date)) ||
        new Date(values.date).toISOString().slice(0, 10) !== values.date
      )
        error(["date"], "Choose a valid date.");
      else if (values.date > todayIST()) error(["date"], "Date can’t be after today.");
      const totals = { from: 0, to: 0 };
      let valid = true;
      for (const side of ["from", "to"] as const) {
        const seen = new Set<string>();
        values[side].forEach((allocation, index) => {
          if (!(side === "from" ? fromIds : toIds).has(allocation.ledgerId)) {
            error([side, index, "ledgerId"], "Choose an account, person or category.");
            valid = false;
          } else if (seen.has(allocation.ledgerId)) {
            error([side, index, "ledgerId"], "Use each account, person or category only once per side.");
            valid = false;
          }
          seen.add(allocation.ledgerId);
          const amount = parsePaise(allocation.amount);
          if (amount === null) {
            error([side, index, "amount"], "Enter a positive amount with at most two decimals.");
            valid = false;
          } else totals[side] += amount;
        });
      }
      if (!allowTransfer && values.from.length + values.to.length < 3)
        error(["root"], "Add at least one more allocation, or use Transfer.");
      if (
        allowTransfer &&
        values.from.length === 1 &&
        values.to.length === 1 &&
        values.from[0].ledgerId &&
        values.from[0].ledgerId === values.to[0].ledgerId
      )
        error(["to", 0, "ledgerId"], "Source and destination must be different accounts.");
      if (!Number.isSafeInteger(totals.from) || !Number.isSafeInteger(totals.to) || totals.from > MAX_PAISE)
        error(["root"], "Total amount is too large.");
      else if (valid && totals.from !== totals.to)
        error(["root"], "From and To totals must match before saving.");
    });
export type SplitFormValues = z.infer<ReturnType<typeof splitSchema>>;
