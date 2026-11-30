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

const endpoint = config.endpoint || "https://money-manager.meegonemad.qzz.io/api/agent/mcp";
const token = config.token;

const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const json = JSON.parse(trimmed);
    const res = await globalThis.fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(json),
    });

    if (res.status === 202 || res.status === 204) {
      return;
    }

    const text = await res.text();
    if (text) {
      process.stdout.write(text.trim() + "\n");
    }
  } catch (err) {
    console.error("Error forwarding MCP message:", err);
  }
});

process.stdin.on("end", () => {
  process.exit(0);
});
