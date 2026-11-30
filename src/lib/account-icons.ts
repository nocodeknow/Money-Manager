import kotakDark from "../../SVG/kotak_811_icon_dark.svg?url";
import amazonDark from "../../SVG/amazon_icon_dark.svg?url";
import amazon from "../../SVG/amazon_icon.svg?url";
import cash from "../../SVG/cash_icon.svg?url";
import clearanceReserve from "../../SVG/clearance_reserve_icon.svg?url";
import flipkart from "../../SVG/flipkart_icon.svg?url";
import hdfc from "../../SVG/hdfc_icon.svg?url";
import idfc from "../assets/idfc-icon.ico?url";
import kotak from "../../SVG/kotak_811_icon.svg?url";
import myntra from "../../SVG/myntra_icon.svg?url";
import payzapp from "../../SVG/payzapp_icon.svg?url";
import sbi from "../../SVG/sbi_icon.svg?url";
import stock from "../../SVG/stock_icon.svg?url";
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
