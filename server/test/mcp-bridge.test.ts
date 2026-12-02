import { afterEach, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const dirs: string[] = [];
function makeCreds(payload: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "mcp-bridge-"));
  dirs.push(dir);
  const path = join(dir, "creds.json");
  writeFileSync(path, JSON.stringify(payload));
  return path;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function runBridge(envOverrides: Record<string, string>, stdinText: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolveResult) => {
    const child = spawn(process.execPath, [resolve("scripts/mcp-bridge.mjs")], {
      env: { ...process.env, ...envOverrides },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => resolveResult({ code, stdout, stderr }));
    child.stdin.end(stdinText);
  });
}

it("fails closed when token is missing or endpoint uses non-local HTTP", async () => {
  const missingToken = makeCreds({ endpoint: "https://example.test/mcp", token: "   " });
  const res1 = await runBridge({ MONEY_MANAGER_MCP_CONFIG: missingToken }, "");
  expect(res1.code).toBe(1);
  expect(res1.stderr).toContain('Missing or empty "token"');

  const validCreds = makeCreds({ token: "secret-token" });
  const res2 = await runBridge(
    { MONEY_MANAGER_MCP_CONFIG: validCreds, MONEY_MANAGER_MCP_URL: "http://example.test/mcp" },
    "",
  );
  expect(res2.code).toBe(1);
  expect(res2.stderr).toContain("Refusing non-HTTPS MCP endpoint");
});

it("emits JSON-RPC -32700 on invalid JSON without hanging and drains in-flight requests on close", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += String(chunk);
    });
    req.on("end", () => {
      const parsed = JSON.parse(body) as { id: number };
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: { ok: true } }));
      }, 30);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const creds = makeCreds({ token: "secret-token" });
    const result = await runBridge(
      {
        MONEY_MANAGER_MCP_CONFIG: creds,
        MONEY_MANAGER_MCP_URL: `http://127.0.0.1:${address.port}/api/agent/mcp`,
      },
      '{bad json\n{"jsonrpc":"2.0","id":7,"method":"ping"}\n',
    );
    expect(result.code).toBe(0);
    const lines = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines).toEqual([
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { jsonrpc: "2.0", id: 7, result: { ok: true } },
    ]);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
