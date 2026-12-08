import capitalGood from "../assets/icons/capital_good_icon.svg?url";
import cashback from "../assets/icons/cashback_icon.svg?url";
import diet from "../assets/icons/diet_icon.svg?url";
import earnings from "../assets/icons/earnings_icon.svg?url";
import expenseAgainstIncome from "../assets/icons/expense_against_income_icon.svg?url";
import fuel from "../assets/icons/fuel_icon.svg?url";
import giftCard from "../assets/icons/gift_card_icon.svg?url";
import junkFood from "../assets/icons/junk_food_icon.svg?url";
import others from "../assets/icons/others_icon.svg?url";
import recurringExpense from "../assets/icons/recurring_expense_icon.svg?url";
import sbInterest from "../assets/icons/sb_interest_icon.svg?url";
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
