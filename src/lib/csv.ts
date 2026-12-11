import { toPaise } from "../../shared/money";
import { r2 } from "./format";

/** A money cell, written as a plain rupee number with two decimals (never formula-guarded). */
export interface CsvMoney {
  paise: number;
}
export type CsvValue = string | CsvMoney | null | undefined;

/** Integer paise to "1234.50" / "-0.05" without floating-point formatting. */
export function paiseToCsvAmount(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new Error("CSV amounts must be integer paise.");
  const abs = Math.abs(paise);
  const body = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return paise < 0 ? `-${body}` : body;
}

/** Rupee values from the ledger state, converted at the paise boundary. */
export const csvMoney = (rupees: number): CsvMoney => ({ paise: toPaise(r2(rupees)) });

/**
 * Escape one cell per RFC 4180 and neutralise spreadsheet formula injection: text that starts with
 * = + - @ (or a tab/carriage return) is prefixed with a single quote. Money cells are emitted as plain
 * numbers so negative amounts stay numeric.
 */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return paiseToCsvAmount(value.paise);
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

export function buildCsv(header: string[], rows: CsvValue[][]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export interface TransactionCsvRow {
  date: string;
  type: string;
  description: string;
  category: string;
  account: string;
  amount: number;
  note?: string;
  balance?: number;
}

/** Pure CSV for the currently filtered transaction or ledger list. */
export function transactionsCsv(rows: TransactionCsvRow[], { runningBalance = false } = {}): string {
  const header = [
    "Date",
    "Type",
    "Description",
    "Category",
    "Account / counterparty",
    "Amount (INR)",
    "Note",
  ];
  if (runningBalance) header.push("Running balance (INR)");
  return buildCsv(
    header,
    rows.map((row) => {
      const cells: CsvValue[] = [
        row.date,
        row.type,
        row.description,
        row.category,
        row.account,
        csvMoney(row.amount),
        row.note ?? "",
      ];
      if (runningBalance) cells.push(row.balance === undefined ? "" : csvMoney(row.balance));
      return cells;
    }),
  );
}

/** Trigger a browser download; the BOM keeps UTF-8 text (₹, names) intact in spreadsheet apps. */
export function downloadCsv(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob(["﻿", content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
