import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { env, SELF } from "./runtime";
import { bootstrapLocalDatabase } from "../db/bootstrap";
import { fixture } from "../../src/test/fixtures/ledger";
import { getImportSettings, importInboxJson } from "../api/import-methods";
import { clearInbox } from "../api/inbox";
import type { AppBindings } from "../index";
let local: AppBindings;
let payload: unknown;
const entry = {
  id: "email-1:txn-1",
  date: "2026-10-03",
  amount: 125.5,
  account: "HDFC",
  direction: "debit",
  narration: "Shop",
};
async function file(entries: unknown[]) {
  payload = { version: 1, entries };
}
const syncInboxJson = (bindings: AppBindings) => importInboxJson(bindings, payload);
beforeEach(async () => {
  await bootstrapLocalDatabase(env.DB, fixture);
  local = env;
});
afterEach(async () => {
  vi.restoreAllMocks();
});
it("defaults to JSON upload and persists exclusive method selection or all off", async () => {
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
it("imports the entire upload every time, including repeated IDs and changed entries", async () => {
  await file([entry, entry]);
  expect(await syncInboxJson(local)).toEqual({ imported: 2, alreadyImported: false });
  expect(await syncInboxJson(local)).toEqual({ imported: 2, alreadyImported: false });
  await file([{ ...entry, amount: 999 }]);
  expect(await syncInboxJson(local)).toEqual({ imported: 1, alreadyImported: false });
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(5);
  await clearInbox(env.DB);
  expect((await syncInboxJson(local)).imported).toBe(1);
  await file([]);
  expect(await syncInboxJson(local)).toEqual({ imported: 0, alreadyImported: false });
});
it("rejects invalid batches without partial imports", async () => {
  await file([entry]);
  await syncInboxJson(local);
  await file([entry, { ...entry, account: "Unknown" }]);
  await expect(syncInboxJson(local)).rejects.toThrow("Account must exactly match");
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(1);
});
it("rejects invalid upload payloads and rolls back failed writes", async () => {
  await expect(importInboxJson(local, {})).rejects.toThrow();
  await file([entry]);
  await env.DB.exec(
    "CREATE TRIGGER reject_local_import BEFORE INSERT ON inbox_entries BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;",
  );
  await expect(syncInboxJson(local)).rejects.toThrow();
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM inbox_entries").first())?.n).toBe(0);
});
it("independent imports each import the complete upload", async () => {
  await file([entry]);
  const results = await Promise.all([syncInboxJson(local), syncInboxJson(local)]);
  expect(results.reduce((sum, result) => sum + result.imported, 0)).toBe(2);
});
