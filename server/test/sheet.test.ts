import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseSheetCsv, syncSheet } from "../api/sheet";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
const header = "Date,Amount,Account,Debit/Credit,Narration\r\n";
const csv = header + '03-10-2026,125.50,HDFC,Debit,"Shop, receipt ""A""\nreference"';
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
});
afterEach(() => vi.restoreAllMocks());
it("parses quoted multiline references, reordered legacy headers and empty sheets", () => {
  expect(parseSheetCsv(csv)[0]).toMatchObject({
    date: "2026-10-03",
    amount: 125.5,
    narration: 'Shop, receipt "A"\nreference',
  });
  expect(
    parseSheetCsv("Date,Type,Amount,Bank Name,Party Name\n03-10-2026,Credit,10,HDFC,Person")[0],
  ).toMatchObject({ direction: "credit", account: "HDFC" });
  expect(parseSheetCsv(header)).toEqual([]);
  for (const text of [
    header + '03-10-2026,10,HDFC,Debit,"open',
    header + '03-10-2026,10,HDFC,Debit,"closed"bad',
    header + "2026-10-03,10,HDFC,Debit,x",
    "Date,Amount\n03-10-2026,10",
  ])
    expect(() => parseSheetCsv(text)).toThrow();
});
it("fetches once per sync and skips an unchanged sheet even after discard", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(csv));
  expect(await syncSheet(env.DB, env.INBOX_SHEET_URL)).toEqual({ imported: 1, alreadyImported: false });
  await env.DB.prepare("DELETE FROM inbox_entries").run();
  expect(await syncSheet(env.DB, env.INBOX_SHEET_URL)).toEqual({ imported: 0, alreadyImported: true });
});
it("rejects invalid rows atomically and can retry a corrected sheet", async () => {
  const mock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(csv + "\n03-10-2026,10,Unknown,Debit,x"));
  await expect(syncSheet(env.DB, env.INBOX_SHEET_URL)).rejects.toThrow("Account must exactly match");
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(0);
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_sheet_receipts").first())?.n).toBe(0);
  mock.mockImplementation(async () => new Response(csv));
  expect((await syncSheet(env.DB, env.INBOX_SHEET_URL)).imported).toBe(1);
});
it("rejects unavailable and oversized responses", async () => {
  const mock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response("Error", { status: 503 }));
  await expect(syncSheet(env.DB, env.INBOX_SHEET_URL)).rejects.toThrow("could not be read");
  mock.mockImplementation(async () => new Response("x".repeat(65537)));
  await expect(syncSheet(env.DB, env.INBOX_SHEET_URL)).rejects.toThrow("64 KiB");
});
