import { z } from "zod/v4";
import { calendarDate, rupees } from "../../../shared/contracts";
import { evaluateAmountExpression, stripAmountFormatting } from "../../lib/amount-expression";
import { fmtDate, todayIST } from "../../lib/format";
export const parseAmount = (value: string) => {
  const clean = stripAmountFormatting(value);
  return clean === "" ? 0 : evaluateAmountExpression(clean);
};
export const createTransactionSchema = () =>
  z
    .object({
      type: z.enum(["expense", "income", "transfer"]),
      date: z.string(),
      amount: z.string(),
      description: z.string().max(500),
      category: z.string(),
      account: z.string(),
      to: z.string(),
      note: z.string().max(4000, "Keep notes under 4,000 characters."),
    })
    .superRefine((v, ctx) => {
      const error = (field: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [field], message });
      const amount = parseAmount(v.amount);
      if (!v.amount.trim()) error("amount", "Enter an amount.");
      else if (!Number.isFinite(amount) || amount <= 0) error("amount", "Amount must be greater than ₹0.");
      else if (Math.round(amount * 100) / 100 !== amount) error("amount", "Use at most two decimal places.");
      else if (!rupees.safeParse(amount).success) error("amount", "Amount is too large.");
      const today = todayIST();
      if (!v.date) error("date", "Choose a date.");
      else if (!calendarDate.safeParse(v.date).success) error("date", "Choose a valid date.");
      else if (v.date > today) error("date", `Date can’t be after today (${fmtDate(today)}).`);
      if (v.type !== "transfer" && !v.category) error("category", "Choose a category.");
      if (!v.account)
        error("account", v.type === "transfer" ? "Choose the source account." : "Choose an account.");
      if (v.type === "transfer") {
        if (!v.to) error("to", "Choose the destination account.");
        else if (v.to === v.account) error("to", "Source and destination must be different accounts.");
      }
    });
export const transactionSchema = createTransactionSchema();
export type TransactionFormValues = z.infer<typeof transactionSchema>;
export const ledgerSchema = (mode: "account" | "person", names: string[]) =>
  z
    .object({
      name: z.string(),
      kind: z.enum(["bank", "cash", "wallet", "giftcard", "other"]),
      opening: z.string(),
    })
    .superRefine((v, ctx) => {
      if (!v.name.trim()) ctx.addIssue({ code: "custom", path: ["name"], message: "Enter a name." });
      else if (names.some((name) => name.toLowerCase() === v.name.trim().toLowerCase()))
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "An account or person with this name already exists.",
        });
      if (
        mode === "account" &&
        (!rupees.safeParse(parseAmount(v.opening)).success || parseAmount(v.opening) < 0)
      )
        ctx.addIssue({
          code: "custom",
          path: ["opening"],
          message: "Enter an opening balance of ₹0 or more with at most two decimal places.",
        });
    });
export const reviewSchema = (accountId: string, isOut: boolean) =>
  z
    .object({
      type: z.enum(["expense", "income", "transfer"]),
      description: z.string().max(500),
      category: z.string(),
      counter: z.string(),
      note: z.string().max(4000, "Keep notes under 4,000 characters."),
    })
    .superRefine((v, ctx) => {
      const error = (field: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [field], message });
      if (v.type === "transfer") {
        if (!v.counter)
          error("counter", isOut ? "Choose where the money went." : "Choose where the money came from.");
        else if (v.counter === accountId)
          error("counter", "Source and destination must be different accounts.");
      } else if (!v.category) error("category", "Choose a category before approving.");
    });
export type ReviewFormValues = z.infer<ReturnType<typeof reviewSchema>>;
