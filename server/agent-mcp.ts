import {
  agentReviewQuerySchema,
  agentTransactionPageSchema,
  agentInboxPageSchema,
} from "../shared/agent-review";
import { readAgentReviewPage } from "./api/agent-review";
import { z } from "zod/v4";
import {
  getAgentInstructions,
  agentInstructionsSchema,
  agentCheckpointSchema,
} from "./api/agent-instructions";
import { getCurrentCheckpointDate } from "./api/checkpoints";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { agentSubmissionSchema, agentReceiptSchema } from "../shared/agent-import";
import { deliverAgentInbox } from "./api/agent-import";
import { exportBackup } from "./api/backup";
import { ApiError } from "./api/errors";
import type { LedgerDatabase } from "./db/sqlite";
import {
  rawIngestAckResultSchema,
  rawIngestAckSchema,
  rawIngestListPageSchema,
  rawIngestListQuerySchema,
} from "../shared/raw-ingest";
import { ackRawEvents, listRawEvents } from "./api/raw-ingest";

/** Stateless JSON transport: no isolate-global sessions, SSE connections or browser cookies. */
export async function handleAgentMcp(
  request: Request,
  db: LedgerDatabase,
  credentialId: string,
  canReadTransactions = false,
) {
  const server = new McpServer(
    { name: "money-manager-inbox", version: "1.0.0" },
    {
      instructions:
        "Call how_to_instructions, then read every list_transactions and list_inbox page before submitting missing alerts. Use consistent revision/inboxRevision/checkpointDate and attach reviewed to submissions. Recheck get_checkpoint; handle late alerts and checkpoint rollback with earlier comparisons. Never post or edit ledger transactions. Stable source IDs and bankReference protect retries; similar amounts are only possible matches.",
    },
  );
  server.registerTool(
    "how_to_instructions",
    {
      title: "Read current Gmail ingestion instructions",
      description:
        "Call at the beginning of every ingestion run. Returns current brief Gmail collection/submission rules, the latest valid reconciliation checkpoint date (null if absent), an example payload and exact active bank, wallet and gift-card ledger names. Uses your separate Gmail connection; this server does not read mail. No balances or transactions are returned.",
      inputSchema: z.strictObject({}),
      outputSchema: agentInstructionsSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const result = await getAgentInstructions(db);
        return { structuredContent: result, content: [{ type: "text", text: result.instructions }] };
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Could not load current ingestion instructions. Retry before processing mail.",
            },
          ],
        };
      }
    },
  );
  server.registerTool(
    "get_checkpoint",
    {
      title: "Read the current reconciliation checkpoint",
      description:
        "Returns the latest valid reconciled-through date, YYYY-MM-DD, or null. Normal scans start after it. Late alerts and checkpoint rollback require earlier comparison; never treat a checkpoint as delivery history. Recheck before submitting. If null, ask the owner for a start date. This is separate from the mailbox cursor and cannot be changed through MCP.",
      inputSchema: z.strictObject({}),
      outputSchema: agentCheckpointSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const result = { date: await getCurrentCheckpointDate(db) };
        return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch {
        return {
          isError: true,
          content: [{ type: "text", text: "Could not load the checkpoint. Retry before processing mail." }],
        };
      }
    },
  );
  for (const kind of ["transactions", "inbox"] as const) {
    server.registerTool(
      kind === "transactions" ? "list_transactions" : "list_inbox",
      {
        title:
          kind === "transactions"
            ? "Read ledger transactions for comparison"
            : "Read pending Inbox entries for comparison",
        description:
          "Read-only comparison page. Defaults to dates strictly after the current checkpoint, or all dates if none exists. Supply after to inspect an earlier interval after rollback or a late alert. Follow every nextCursor; restart on 409. Compare journal account movements, not just total amounts. No write access is granted.",
        inputSchema: agentReviewQuerySchema,
        outputSchema: kind === "transactions" ? agentTransactionPageSchema : agentInboxPageSchema,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (input) => {
        try {
          if (!canReadTransactions)
            throw new ApiError(
              403,
              "Reconnect and approve transactions:read to compare ledger and Inbox entries.",
            );
          const result = await readAgentReviewPage(db, kind, input);
          return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  status: error instanceof ApiError ? error.status : 503,
                  error:
                    error instanceof ApiError
                      ? error.message
                      : "Could not read comparison data. Retry before submitting.",
                }),
              },
            ],
          };
        }
      },
    );
  }
  server.registerTool(
    "submit_inbox_entries",
    {
      title: "Deliver transactions to Money Manager Inbox",
      description:
        "Read how_to_instructions and both paginated comparison tools first. Attach reviewed from the complete read; 409 means refresh both reads. Stage up to 100 missing alerts for owner review. Use immutable source/message IDs; include a real unique bankReference when available. Confirmed retries return already_received; conflicting contents fail closed. Never suppress uncertain matches based only on date and amount. No ledger transactions can be written.",
      inputSchema: agentSubmissionSchema,
      outputSchema: agentReceiptSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        const receipt = await deliverAgentInbox(db, credentialId, input, canReadTransactions);
        return { structuredContent: receipt, content: [{ type: "text", text: JSON.stringify(receipt) }] };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: error instanceof ApiError ? error.status : 503,
                error:
                  error instanceof ApiError
                    ? error.message
                    : "Money Manager could not complete this import. Retry the identical batch.",
              }),
            },
          ],
        };
      }
    },
  );
  server.registerTool(
    "list_raw_events",
    {
      title: "Read staged raw email, SMS, and webhook alerts",
      description:
        "Read-only paginated list of raw alerts staged by Money Manager webhooks and Gmail Pub/Sub sync (defaults to status='pending'). Follow nextCursor until null. Do not acknowledge events until submit_inbox_entries confirms accepted or already_received.",
      inputSchema: rawIngestListQuerySchema,
      outputSchema: rawIngestListPageSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      try {
        if (!canReadTransactions)
          throw new ApiError(403, "Reconnect and approve transactions:read to read staged raw events.");
        const page = await listRawEvents(db, input);
        return { structuredContent: page, content: [{ type: "text", text: JSON.stringify(page) }] };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: error instanceof ApiError ? error.status : 503,
                error: error instanceof ApiError ? error.message : "Could not read staged raw events.",
              }),
            },
          ],
        };
      }
    },
  );
  server.registerTool(
    "ack_raw_events",
    {
      title: "Acknowledge staged raw events after Inbox delivery",
      description:
        "Mark staged raw events as 'processed' (after submit_inbox_entries returns accepted or already_received) or 'ignored' (for OTPs, promotions, reminders, or failed payments). Never mark events processed before Inbox delivery succeeds.",
      inputSchema: rawIngestAckSchema,
      outputSchema: rawIngestAckResultSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        if (!canReadTransactions)
          throw new ApiError(403, "Reconnect and approve transactions:read to acknowledge raw events.");
        const result = await ackRawEvents(db, input);
        return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: error instanceof ApiError ? error.status : 503,
                error: error instanceof ApiError ? error.message : "Could not acknowledge raw events.",
              }),
            },
          ],
        };
      }
    },
  );
  server.registerTool(
    "download_backup",
    {
      title: "Download the Money Manager ledger backup",
      description:
        "Returns the same restorable JSON file as Settings → Backup, including all accounts, people, categories and posted transactions across all dates. Save the embedded resource text as the JSON file named in its URI.",
      inputSchema: z.strictObject({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        if (!canReadTransactions)
          throw new ApiError(403, "Reconnect and approve transactions:read to download the ledger backup.");
        const backup = await exportBackup(db);
        return {
          content: [
            {
              type: "resource",
              resource: {
                uri: `money-manager://backup/money-manager-backup-${backup.exportedOn}.json`,
                mimeType: "application/json",
                text: JSON.stringify(backup),
              },
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: error instanceof ApiError ? error.status : 503,
                error: error instanceof ApiError ? error.message : "Could not export the ledger backup.",
              }),
            },
          ],
        };
      }
    },
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 72 * 1024,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
