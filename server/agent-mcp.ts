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
import { ApiError } from "./api/errors";
import type { LedgerDatabase } from "./db/sqlite";

/** Stateless JSON transport: no isolate-global sessions, SSE connections or browser cookies. */
export async function handleAgentMcp(request: Request, db: LedgerDatabase, credentialId: string) {
  const server = new McpServer(
    { name: "money-manager-inbox", version: "1.0.0" },
    {
      instructions:
        "Call how_to_instructions at the start of every run for current Gmail ingestion rules, reconciliation cutoff and exact ledger names. Recheck get_checkpoint before delivery; only parse and submit transactions dated strictly after the latest valid checkpoint date. Submit transaction hints to Inbox for owner review. Never post ledger transactions. Use stable source/message transaction IDs and retry identical payloads after uncertain delivery. Conflicting source IDs require owner review. Empty entries records a successful mailbox check.",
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
        "Returns only the latest valid reconciled-through date, YYYY-MM-DD, or null if none exists. Only parse and push transactions dated strictly after this date; exclude the checkpoint day. Invalidated checkpoints are ignored. Recheck before submitting. If null, ask the owner for a start date. This is not the agent's mailbox cursor and cannot be changed through MCP.",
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
  server.registerTool(
    "submit_inbox_entries",
    {
      title: "Deliver transactions to Money Manager Inbox",
      description:
        "Read how_to_instructions first and recheck get_checkpoint before delivery. Submit only transactions dated strictly after its reconciled-through date. Stage up to 100 extracted transaction alerts for owner review. No balances change. Use a stable provider/mailbox source and immutable per-message transaction IDs. Identical retries return already_received, even after approval/discard; changed content for an existing ID fails with 409. Supply an empty entries array only after a successful mailbox check with nothing to deliver.",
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
        const receipt = await deliverAgentInbox(db, credentialId, input);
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
