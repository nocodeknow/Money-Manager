import { z } from "zod";
import { rupees } from "../../../shared/contracts";
import { TODAY, fmtDate } from "../../lib/format";
export const parseAmount = (value: string) => Number(value.replace(/[,₹\s]/g, ""));
export const createTransactionSchema = (allowPersonToPerson = false) =>
  z
    .object({
      type: z.enum(["expense", "income", "transfer"]),
      date: z.string(),
      amount: z.string(),
      description: z.string(),
      category: z.string(),
      account: z.string(),
      to: z.string(),
      note: z.string(),
    })
    .superRefine((v, ctx) => {
      const error = (field: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [field], message });
      const amount = parseAmount(v.amount);
      if (!v.amount.trim()) error("amount", "Enter an amount.");
      else if (!Number.isFinite(amount) || amount <= 0) error("amount", "Amount must be greater than ₹0.");
      else if (Math.round(amount * 100) / 100 !== amount) error("amount", "Use at most two decimal places.");
      if (!v.date) error("date", "Choose a date.");
      else if (v.date > TODAY) error("date", `Date can’t be after today (${fmtDate(TODAY)}).`);
      if (v.type !== "transfer") {
        if (!v.description.trim())
          error(
            "description",
            v.type === "expense"
              ? "Enter a merchant or description."
              : "Enter who paid you or a description.",
          );
        if (!v.category) error("category", "Choose a category.");
      }
      if (!v.account)
        error("account", v.type === "transfer" ? "Choose the source account." : "Choose an account.");
      if (v.type === "transfer") {
        if (!v.to) error("to", "Choose the destination account.");
        else if (v.to === v.account) error("to", "Source and destination must be different accounts.");
        else if (!allowPersonToPerson && v.account.startsWith("per_") && v.to.startsWith("per_"))
          error("to", "At least one side must be one of your own accounts.");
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
      description: z.string(),
      category: z.string(),
      counter: z.string(),
      note: z.string(),
    })
    .superRefine((v, ctx) => {
      const error = (field: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [field], message });
      if (!v.description.trim()) error("description", "Description can’t be empty.");
      if (v.type === "transfer") {
        if (!v.counter)
          error("counter", isOut ? "Choose where the money went." : "Choose where the money came from.");
        else if (v.counter === accountId)
          error("counter", "Source and destination must be different accounts.");
      } else if (!v.category) error("category", "Choose a category before approving.");
    });
export type ReviewFormValues = z.infer<ReturnType<typeof reviewSchema>>;
