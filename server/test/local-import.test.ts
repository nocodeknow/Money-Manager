import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { env, SELF } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { getImportSettings, syncLocalInbox } from "../api/import-methods";
import { clearInbox } from "../api/inbox";
import type { AppBindings } from "../index";
let directory: string;
let local: AppBindings;
const entry = {
  id: "email-1:txn-1",
  date: "2026-10-03",
  amount: 125.5,
  account: "HDFC",
  direction: "debit",
  narration: "Shop",
};
async function file(entries: unknown[]) {
  await writeFile(local.INBOX_LOCAL_PATH!, JSON.stringify({ version: 1, entries }));
}
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  directory = await mkdtemp(join(tmpdir(), "money-manager-import-"));
  local = { ...env, INBOX_LOCAL_PATH: join(directory, "inbox.json") };
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});
it("defaults to local JSON and persists exclusive method selection or all off", async () => {
  expect((await getImportSettings(local)).enabledMethods).toEqual(["local-json"]);
  const save = (enabledMethods: string[]) =>
    SELF.fetch("http://localhost/api/import-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabledMethods }),
    });
  expect((await save(["google-sheets", "local-json"])).status).toBe(400);
  expect((await save(["google-sheets"])).status).toBe(200);
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("Date,Amount,Account,Debit/Credit,Narration\n"));
  expect(
    (
      await SELF.fetch("http://localhost/api/inbox/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
  ).toBe(200);
  expect(fetcher).toHaveBeenCalledWith(env.INBOX_SHEET_URL, expect.anything());
  await save([]);
  expect((await getImportSettings(local)).enabledMethods).toEqual([]);
  expect(
    (
      await SELF.fetch("http://localhost/api/inbox/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
  ).toBe(400);
});
it("imports the entire file every time, including repeated IDs and changed entries", async () => {
  await file([entry, entry]);
  expect(await syncLocalInbox(local)).toEqual({ imported: 2, alreadyImported: false });
  expect(await syncLocalInbox(local)).toEqual({ imported: 2, alreadyImported: false });
  await file([{ ...entry, amount: 999 }]);
  expect(await syncLocalInbox(local)).toEqual({ imported: 1, alreadyImported: false });
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(5);
  await clearInbox(env.DB);
  expect((await syncLocalInbox(local)).imported).toBe(1);
  await file([]);
  expect(await syncLocalInbox(local)).toEqual({ imported: 0, alreadyImported: false });
});
it("rejects invalid batches without partial imports", async () => {
  await file([entry]);
  await syncLocalInbox(local);
  await file([entry, { ...entry, account: "Unknown" }]);
  await expect(syncLocalInbox(local)).rejects.toThrow("Account must exactly match");
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(1);
});
it("rejects missing, malformed, oversized files and rolls back failed writes", async () => {
  await expect(syncLocalInbox(local)).rejects.toThrow("Could not read");
  await writeFile(local.INBOX_LOCAL_PATH!, "{");
  await expect(syncLocalInbox(local)).rejects.toThrow("valid JSON");
  await writeFile(local.INBOX_LOCAL_PATH!, " ".repeat(65537));
  await expect(syncLocalInbox(local)).rejects.toThrow("64 KiB");
  await file([entry]);
  await env.DB.exec(
    "CREATE TRIGGER reject_local_import BEFORE INSERT ON inbox_entries BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;",
  );
  await expect(syncLocalInbox(local)).rejects.toThrow();
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(0);
});
it("independent imports each import the complete file", async () => {
  await file([entry]);
  const results = await Promise.all([syncLocalInbox(local), syncLocalInbox(local)]);
  expect(results.reduce((sum, result) => sum + result.imported, 0)).toBe(2);
});
