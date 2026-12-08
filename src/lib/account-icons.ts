import kotakDark from "../assets/icons/kotak_811_icon_dark.svg?url";
import amazonDark from "../assets/icons/amazon_icon_dark.svg?url";
import amazon from "../assets/icons/amazon_icon.svg?url";
import cash from "../assets/icons/cash_icon.svg?url";
import clearanceReserve from "../assets/icons/clearance_reserve_icon.svg?url";
import flipkart from "../assets/icons/flipkart_icon.svg?url";
import hdfc from "../assets/icons/hdfc_icon.svg?url";
import idfc from "../assets/idfc-icon.webp?url";
import kotak from "../assets/icons/kotak_811_icon.svg?url";
import myntra from "../assets/icons/myntra_icon.svg?url";
import payzapp from "../assets/icons/payzapp_icon.svg?url";
import sbi from "../assets/icons/sbi_icon.svg?url";
import stock from "../assets/icons/stock_icon.svg?url";
import type { Account } from "../types";

/** Keep artwork references in one place; stable IDs preserve icons when accounts are renamed. */
const accountArtwork: Record<string, string> = {
  acc_amazon: amazon,
  acc_cash: cash,
  acc_clearance_reserve: clearanceReserve,
  acc_flipkart: flipkart,
  acc_hdfc: hdfc,
  acc_idfc: idfc,
  acc_kotak: kotak,
  acc_myntra: myntra,
  acc_payzapp: payzapp,
  acc_sbi: sbi,
  acc_stock: stock,
  acc_stocks: stock,
};

const namedArtwork: Record<string, string> = {
  amazon,
  cash,
  clearancereserve: clearanceReserve,
  flipkart,
  hdfc,
  hdfcbank: hdfc,
  idfc,
  idfcbank: idfc,
  idfcfirst: idfc,
  idfcfirstbank: idfc,
  kotak,
  kotak811: kotak,
  kotakbank: kotak,
  myntra,
  payzapp,
  sbi,
  statebankofindia: sbi,
  stock,
  stocks: stock,
};

export function accountIconSource(account: Pick<Account, "id" | "name">): string | undefined {
  return accountArtwork[account.id] ?? namedArtwork[account.name.toLowerCase().replace(/[^a-z0-9]/g, "")];
}

/** Dark variants retain the original brand colors except for dark details. */
export function accountDarkIconSource(artwork: string): string | undefined {
  if (artwork === amazon) return amazonDark;
  if (artwork === kotak) return kotakDark;
  return undefined;
}
