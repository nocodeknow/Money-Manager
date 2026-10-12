import type { LedgerDatabase } from "../db/sqlite";
import { ApiError } from "./errors";
import { ingestInbox } from "./inbox";

// RFC 4180 fields: quoted commas, escaped quotes and embedded newlines.
export function parseSheetCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += char;
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
      closed = false;
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      closed = false;
    } else {
      if (closed || char === '"') throw new ApiError(400, "Invalid CSV quoting. Nothing was imported.");
      field += char;
    }
  }
  if (quoted) throw new ApiError(400, "Incomplete CSV field. Nothing was imported.");
  if (field || row.length || closed) {
    row.push(field);
    rows.push(row);
  }
  const headers = rows.shift()?.map((header) => header.trim()) ?? [];
  const aliases = [
    ["Date"],
    ["Amount"],
    ["Account", "Bank Name"],
    ["Debit/Credit", "Type"],
    ["Narration", "Party Name"],
  ];
  const columns = aliases.map((names) => {
    const matches = headers.flatMap((header, i) => (names.includes(header) ? [i] : []));
    if (matches.length !== 1)
      throw new ApiError(400, `Sheet needs one ${names[0]} column. Nothing was imported.`);
    return matches[0];
  });
  return rows
    .filter((cells) => cells.some((cell) => cell.trim()))
    .map((cells, index) => {
      if (cells.length !== headers.length)
        throw new ApiError(400, `Entry ${index + 1}: Incorrect column count. Nothing was imported.`);
      const [date, amount, account, direction, narration] = columns.map((column) => cells[column]);
      const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(date);
      if (!match || !/^\d+(\.\d{1,2})?$/.test(amount))
        throw new ApiError(
          400,
          `Entry ${index + 1}: Use DD-MM-YYYY and a numeric rupee amount. Nothing was imported.`,
        );
      return {
        date: `${match[3]}-${match[2]}-${match[1]}`,
        amount: Number(amount),
        account,
        direction: direction.toLowerCase(),
        narration,
      };
    });
}

export async function syncSheet(binding: LedgerDatabase, url: string) {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  } catch {
    throw new ApiError(400, "Could not reach Google Sheets. Please retry.");
  }
  if (!response.ok || !response.body)
    throw new ApiError(400, "Google Sheets could not be read. Check that CSV publishing is enabled.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 64 * 1024) throw new ApiError(400, "Sheet exceeds the 64 KiB import limit.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const entries = parseSheetCsv(new TextDecoder().decode(bytes));
  if (!entries.length) return { imported: 0, alreadyImported: false };
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([url, entries])),
  );
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const existing = await binding
    .prepare("SELECT hash FROM inbox_sheet_receipts WHERE hash = ?")
    .bind(hash)
    .first();
  if (existing) return { imported: 0, alreadyImported: true };
  return ingestInbox(binding, { version: 1, entries }, hash);
}
