#!/usr/bin/env node
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import console from "node:console";
import process from "node:process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const credsPath =
  process.env.MONEY_MANAGER_MCP_CONFIG || join(__dirname, "../private/agent-mcp-credentials.json");

let config;
try {
  config = JSON.parse(readFileSync(credsPath, "utf8"));
} catch (err) {
  console.error(`Failed to read Money Manager credentials from ${credsPath}:`, err.message);
  process.exit(1);
}

const endpoint =
  process.env.MONEY_MANAGER_MCP_URL ||
  config.endpoint ||
  "https://money-manager.meegonemad.qzz.io/api/agent/mcp";
try {
  const parsedEndpoint = new globalThis.URL(endpoint);
  const isLocalHttp =
    parsedEndpoint.protocol === "http:" &&
    (parsedEndpoint.hostname === "127.0.0.1" || parsedEndpoint.hostname === "localhost");
  if (parsedEndpoint.protocol !== "https:" && !isLocalHttp) {
    console.error(`Refusing non-HTTPS MCP endpoint: ${endpoint}`);
    process.exit(1);
  }
} catch {
  console.error(`Invalid MCP endpoint URL: ${endpoint}`);
  process.exit(1);
}
const token = typeof config.token === "string" ? config.token.trim() : "";
if (!token) {
  console.error(`Missing or empty "token" in ${credsPath}.`);
  process.exit(1);
}

function writeJsonRpcError(id, code, message) {
  if (id === undefined) return;
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

let pending = 0;
let stdinEnded = false;
const maybeExit = () => {
  if (stdinEnded && pending === 0) process.exit(0);
};

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  pending += 1;
  void (async () => {
    let requestId;
    try {
      let json;
      try {
        json = JSON.parse(trimmed);
      } catch (err) {
        console.error("Invalid JSON-RPC input:", err);
        writeJsonRpcError(null, -32700, "Parse error");
        return;
      }
      requestId = typeof json === "object" && json !== null && "id" in json ? json.id : undefined;
      const res = await globalThis.fetch(endpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(json),
        signal: globalThis.AbortSignal.timeout(30_000),
      });

      if (res.status === 202 || res.status === 204) {
        return;
      }

      const text = await res.text();
      if (!res.ok) {
        if (text) {
          try {
            const parsed = JSON.parse(text);
            if (typeof parsed === "object" && parsed !== null && "jsonrpc" in parsed) {
              process.stdout.write(text.trim() + "\n");
              return;
            }
          } catch {
            // Non-JSON error response; wrap as a JSON-RPC error below.
          }
        }
        writeJsonRpcError(requestId, -32603, `MCP endpoint returned HTTP ${res.status}.`);
        return;
      }

      if (text) {
        process.stdout.write(text.trim() + "\n");
      }
    } catch (err) {
      console.error("Error forwarding MCP message:", err);
      writeJsonRpcError(
        requestId,
        -32603,
        err instanceof Error ? err.message : "MCP transport request failed.",
      );
    } finally {
      pending -= 1;
      maybeExit();
    }
  })();
});

rl.on("close", () => {
  stdinEnded = true;
  maybeExit();
});
