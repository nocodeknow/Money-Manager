import capitalGood from "../../SVG/capital_good_icon.svg?url";
import cashback from "../../SVG/cashback_icon.svg?url";
import diet from "../../SVG/diet_icon.svg?url";
import earnings from "../../SVG/earnings_icon.svg?url";
import expenseAgainstIncome from "../../SVG/expense_against_income_icon.svg?url";
import fuel from "../../SVG/fuel_icon.svg?url";
import giftCard from "../../SVG/gift_card_icon.svg?url";
import junkFood from "../../SVG/junk_food_icon.svg?url";
import others from "../../SVG/others_icon.svg?url";
import recurringExpense from "../../SVG/recurring_expense_icon.svg?url";
import sbInterest from "../../SVG/sb_interest_icon.svg?url";
import type { Category } from "../types";

const categoryArtwork: Record<string, string> = {
  capitalgood: capitalGood,
  cashback,
  diet,
  earnings,
  expenseagainstincome: expenseAgainstIncome,
  fuel,
  giftcarddiscount: giftCard,
  junkfood: junkFood,
  others,
  recurringexpense: recurringExpense,
  sbinterest: sbInterest,
};

export function categoryIconSource(category: Pick<Category, "name">): string | undefined {
  return categoryArtwork[category.name.toLowerCase().replace(/[^a-z0-9]/g, "")];
}
