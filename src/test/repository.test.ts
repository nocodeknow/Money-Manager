import { afterEach, expect, it, vi } from "vitest";
import { createApiRepository } from "../data/repository";
import { AUTH_REQUIRED_EVENT } from "../lib/auth-client";
import { CHECKPOINT_CONFIRM_EVENT } from "../lib/checkpoint-confirmation";
import { fixture } from "./fixtures/ledger";
import { BASE_VERSION_HEADER, transactionVersionTag } from "../../shared/history";

afterEach(() => {
  vi.restoreAllMocks();
});

it("loads snapshots and rejects malformed payloads", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(fixture))
    .mockResolvedValueOnce(Response.json({ invalid: true }));
  const repo = createApiRepository(fetcher);

  expect(await repo.loadSnapshot()).toEqual(fixture);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/snapshot",
    expect.objectContaining({ method: "GET", credentials: "same-origin", cache: "no-store" }),
  );
  await expect(repo.loadSnapshot()).rejects.toThrow("invalid snapshot");
});

it("dispatches auth-required on 401 and handles 204 and chunked clearInbox requests", async () => {
  const authListener = vi.fn();
  window.addEventListener(AUTH_REQUIRED_EVENT, authListener);
  try {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: "Sign in required." }, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const repo = createApiRepository(fetcher);

    await expect(repo.loadInbox()).rejects.toThrow("Sign in required.");
    expect(authListener).toHaveBeenCalledTimes(1);

    await repo.deleteTransaction("tx_1");
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      "/api/transactions/tx_1",
      expect.objectContaining({ method: "DELETE" }),
    );

    const ids = Array.from({ length: 1200 }, (_, i) => `id_${i}`);
    await repo.clearInbox(ids);
    expect(fetcher).toHaveBeenCalledTimes(4);
  } finally {
    window.removeEventListener(AUTH_REQUIRED_EVENT, authListener);
  }
});

it("retries once with checkpoint confirmation header when the user confirms a 409 warning", async () => {
  const warning = {
    token: "confirm-token-123",
    affectedDate: "2026-09-25",
    currentDate: "2026-09-30",
    rollbackDate: null,
    invalidatedCount: 1,
  };
  const onConfirm = (event: Event) => {
    event.preventDefault();
    const detail = (event as CustomEvent<{ resolve: (confirmed: boolean) => void }>).detail;
    detail.resolve(true);
  };
  window.addEventListener(CHECKPOINT_CONFIRM_EVENT, onConfirm);
  try {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ error: "Confirm rollback.", checkpointWarning: warning }, { status: 409 }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const repo = createApiRepository(fetcher);

    await repo.deleteTransaction("tx_1");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      "/api/transactions/tx_1",
      expect.objectContaining({
        method: "DELETE",
        headers: expect.objectContaining({ "X-Checkpoint-Confirmation": "confirm-token-123" }),
      }),
    );
  } finally {
    window.removeEventListener(CHECKPOINT_CONFIRM_EVENT, onConfirm);
  }
});

it("sends the base version tag with transaction edits and surfaces stale-edit conflicts", async () => {
  const tx = fixture.transactions[0];
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(tx))
    .mockResolvedValueOnce(
      Response.json({ error: "This transaction was changed elsewhere." }, { status: 409 }),
    );
  const repo = createApiRepository(fetcher);
  const tag = transactionVersionTag(tx);
  expect(await repo.updateTransaction(tx, tag)).toEqual(tx);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/transactions/${tx.id}`,
    expect.objectContaining({
      method: "PUT",
      headers: expect.objectContaining({ [BASE_VERSION_HEADER]: tag }),
    }),
  );
  await expect(repo.updateTransaction(tx, tag)).rejects.toThrow("changed elsewhere");
});
