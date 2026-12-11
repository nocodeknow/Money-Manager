import { createHash } from "node:crypto";
import { checkpointWriteSchema } from "../shared/checkpoints";
import {
  checkpointContext,
  CheckpointWarningError,
  listCheckpoints,
  createCheckpoint,
} from "./api/checkpoints";
import type { LedgerDatabase } from "./db/sqlite";
export interface AppBindings {
  DB: LedgerDatabase;
}
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod/v4";
import {
  accountWriteSchema,
  personWriteSchema,
  transactionWriteSchema,
  categoryWriteSchema,
  archiveWriteSchema,
  ledgerId,
} from "../shared/contracts";
import { MAX_BACKUP_BYTES, restoreRequestSchema } from "../shared/backup";
import { exportBackup, previewRestore, restoreBackup } from "./api/backup";
import { loadSnapshot } from "./db/repository";
import { ApiError } from "./api/errors";
import { deleteLedger, saveCategory, setLedgerArchived, updateBalanceLedger } from "./api/settings";
import { addLedger, saveTransaction, deleteTransaction } from "./api/ledger";
import { clearInbox, listInbox } from "./api/inbox";
import { listRawEvents } from "./api/raw-ingest";

import { listTransactionHistory, undoTransactionHistory } from "./api/history";
import { BASE_VERSION_HEADER } from "../shared/history";

const app = new Hono<{ Bindings: AppBindings; Variables: { rawBody?: string } }>();
app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  if (!["GET", "HEAD"].includes(c.req.method)) {
    const origin = c.req.header("Origin");
    if (origin && origin !== new URL(c.req.url).origin)
      return c.json({ error: "Cross-origin writes are not allowed." }, 403);
    if (c.req.header("Sec-Fetch-Site") === "cross-site")
      return c.json({ error: "Cross-origin writes are not allowed." }, 403);
    if (
      ["POST", "PUT", "PATCH"].includes(c.req.method) &&
      c.req.header("Content-Type")?.split(";")[0].trim() !== "application/json"
    )
      return c.json({ error: "Send an application/json request." }, 415);
  }
  await next();
});
app.use("/api/*", async (c, next) => {
  const backupPath = ["/api/backup/preview", "/api/backup/restore"].includes(c.req.path);
  return bodyLimit({
    maxSize: backupPath ? MAX_BACKUP_BYTES + 1024 : 64 * 1024,
    onError: (c) =>
      c.json({ error: backupPath ? "Backup must be no larger than 8 MiB." : "Request is too large." }, 413),
  })(c, next);
});
const checkpointBypassPaths = new Set(["/api/backup/preview", "/api/checkpoints"]);
app.use("/api/*", async (c, next) => {
  if (!["GET", "HEAD"].includes(c.req.method) && !checkpointBypassPaths.has(c.req.path)) {
    // Read the body once and reuse it in jsonBody() so 8 MiB restores are never double-buffered.
    const rawBody = await c.req.text();
    c.set("rawBody", rawBody);
    const requestKey = createHash("sha256")
      .update(c.req.method + c.req.path + rawBody)
      .digest("hex");
    c.env = {
      ...c.env,
      DB: checkpointContext(c.env.DB, c.req.header("X-Checkpoint-Confirmation"), requestKey),
    };
  }
  await next();
});
app.get("/api/checkpoints", async (c) => c.json(await listCheckpoints(c.env.DB)));
app.post("/api/checkpoints", async (c) =>
  c.json(await createCheckpoint(c.env.DB, checkpointWriteSchema.parse(await jsonBody(c))), 201),
);
async function jsonBody(c: {
  req: { raw: Request };
  get: (k: "rawBody") => string | undefined;
}): Promise<unknown> {
  try {
    const cached = c.get("rawBody");
    return cached !== undefined ? JSON.parse(cached) : await c.req.raw.json();
  } catch {
    throw new ApiError(400, "Request body must contain valid JSON.");
  }
}
app.get("/api/snapshot", async (c) => c.json(await loadSnapshot(c.env.DB)));
app.get("/api/inbox", async (c) => c.json(await listInbox(c.env.DB)));
app.get("/api/inbox/pending-raw", async (c) =>
  c.json(
    await listRawEvents(c.env.DB, {
      status: "pending",
      limit: 100,
      cursor: c.req.query("cursor") || undefined,
    }),
  ),
);
app.delete("/api/inbox", async (c) => {
  await clearInbox(c.env.DB, await jsonBody(c));
  return c.body(null, 204);
});
app.post("/api/inbox/:id/approve", async (c) => {
  const id = z.string().uuid().parse(c.req.param("id"));
  const input = transactionWriteSchema.parse(await jsonBody(c));
  if (input.id !== `tx_${id}`) throw new ApiError(400, "Transaction ID must match this Inbox entry.");
  return c.json((await saveTransaction(c.env.DB, input, "create", id)).transaction, 201);
});
app.delete("/api/inbox/:id", async (c) => {
  const id = z.string().uuid().parse(c.req.param("id"));
  await c.env.DB.prepare("DELETE FROM inbox_entries WHERE id = ?").bind(id).run();
  return c.body(null, 204);
});
app.get("/api/transaction-history", async (c) => {
  const cursor = z.coerce.number().int().positive().safeParse(c.req.query("cursor"));
  if (c.req.query("cursor") !== undefined && !cursor.success)
    throw new ApiError(400, "Invalid history cursor.");
  return c.json(await listTransactionHistory(c.env.DB, cursor.success ? cursor.data : undefined));
});
app.post("/api/transaction-history/:id/undo", async (c) => {
  const id = z.coerce.number().int().positive().parse(c.req.param("id"));
  return c.json(await undoTransactionHistory(c.env.DB, id));
});
app.post("/api/transactions", async (c) => {
  const input = transactionWriteSchema.parse(await jsonBody(c));
  const result = await saveTransaction(c.env.DB, input, "create");
  return c.json(result.transaction, result.created ? 201 : 200);
});
app.put("/api/transactions/:id", async (c) => {
  const input = transactionWriteSchema.parse(await jsonBody(c));
  if (input.id !== c.req.param("id")) throw new ApiError(400, "Transaction ID does not match the URL.");
  const baseVersion = c.req.header(BASE_VERSION_HEADER)?.trim() || undefined;
  return c.json(
    (await saveTransaction(c.env.DB, input, "update", undefined, undefined, baseVersion)).transaction,
  );
});
app.delete("/api/transactions/:id", async (c) => {
  const id = z.string().min(1).max(120).parse(c.req.param("id"));
  await deleteTransaction(c.env.DB, id);
  return c.body(null, 204);
});
app.post("/api/accounts", async (c) =>
  c.json(await addLedger(c.env.DB, accountWriteSchema.parse(await jsonBody(c)), "asset"), 201),
);
app.post("/api/people", async (c) =>
  c.json(await addLedger(c.env.DB, personWriteSchema.parse(await jsonBody(c)), "person"), 201),
);
app.put("/api/accounts/:id", async (c) => {
  const input = accountWriteSchema.parse(await jsonBody(c));
  if (input.id !== c.req.param("id")) throw new ApiError(400, "Account ID does not match the URL.");
  return c.json(await updateBalanceLedger(c.env.DB, input, "asset"));
});
app.put("/api/people/:id", async (c) => {
  const input = personWriteSchema.parse(await jsonBody(c));
  if (input.id !== c.req.param("id")) throw new ApiError(400, "Person ID does not match the URL.");
  return c.json(await updateBalanceLedger(c.env.DB, input, "person"));
});
app.post("/api/categories", async (c) =>
  c.json(await saveCategory(c.env.DB, categoryWriteSchema.parse(await jsonBody(c)), "create"), 201),
);
app.put("/api/categories/:id", async (c) => {
  const input = categoryWriteSchema.parse(await jsonBody(c));
  if (input.id !== c.req.param("id")) throw new ApiError(400, "Category ID does not match the URL.");
  return c.json(await saveCategory(c.env.DB, input, "update"));
});
app.delete("/api/ledgers/:id", async (c) =>
  c.json(await deleteLedger(c.env.DB, ledgerId.parse(c.req.param("id")))),
);
app.put("/api/ledgers/:id/archive", async (c) => {
  const input = archiveWriteSchema.parse(await jsonBody(c));
  return c.json(await setLedgerArchived(c.env.DB, ledgerId.parse(c.req.param("id")), input.archived));
});
app.get("/api/backup", async (c) => {
  const backup = await exportBackup(c.env.DB);
  c.header("Content-Disposition", `attachment; filename="money-manager-backup-${backup.exportedOn}.json"`);
  return c.json(backup);
});
app.post("/api/backup/preview", async (c) => c.json(await previewRestore(c.env.DB, await jsonBody(c))));
app.post("/api/backup/restore", async (c) =>
  c.json(await restoreBackup(c.env.DB, restoreRequestSchema.parse(await jsonBody(c)))),
);
app.notFound((c) => c.json({ error: "API route not found." }, 404));
app.onError((error, c) => {
  if (error instanceof CheckpointWarningError)
    return c.json({ error: error.message, checkpointWarning: error.warning }, 409);
  if (error instanceof z.ZodError)
    return c.json({ error: error.issues[0]?.message ?? "Invalid request." }, 400);
  if (error instanceof ApiError) return c.json({ error: error.message }, error.status);
  // Log no request bodies, notes, merchant names, or database error text containing user data.
  console.error(
    JSON.stringify({ event: "api_request_failed", method: c.req.method, requestId: crypto.randomUUID() }),
  );
  return c.json({ error: "The ledger could not be saved or loaded. Please retry." }, 500);
});
export default app;
