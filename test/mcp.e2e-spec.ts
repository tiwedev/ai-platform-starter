import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const apiKey = `ak_${"m".repeat(43)}`;
const chunkId = "aee90ba1-d7f1-444b-8a11-f9ba70aeb088";
const hit = {
  chunk_id: chunkId,
  document_path: "engineering/reviews.md",
  title: "Code Reviews",
  content: "Review every production change.",
  score: 0.9,
};

describe("MCP stdio server", () => {
  let url: string;
  let client: Client;
  const calls: Array<{
    method: string | undefined;
    path: string | undefined;
    key: string | undefined;
    groups: string | undefined;
    body: unknown;
  }> = [];
  const backend = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("end", () => {
      const request: { query: string } = JSON.parse(body);
      calls.push({
        method: req.method,
        path: req.url,
        key: req.headers["x-api-key"] as string | undefined,
        groups: req.headers["x-user-groups"] as string | undefined,
        body: request,
      });
      if (request.query === "backend-failure") {
        res.writeHead(401);
        res.end("secret backend details");
      } else if (request.query === "redirect") {
        res.writeHead(302, { location: `${url}/v1/knowledge/search` });
        res.end();
      } else if (request.query === "bad-response") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"unexpected":true}');
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify([hit]));
      }
    });
  });

  beforeAll(async () => {
    await new Promise<void>((resolve, reject) => {
      backend.once("error", reject);
      backend.listen(0, "127.0.0.1", resolve);
    });
    url = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
    client = new Client({ name: "test-client", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["dist/mcp/main.js"],
      env: {
        MCP_API_KEY: apiKey,
        MCP_USER_GROUPS: "engineering",
        MCP_KNOWLEDGE_URL: url,
        MCP_TIMEOUT_MS: "5000",
      },
      stderr: "pipe",
    });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client?.close();
    await new Promise<void>((resolve, reject) =>
      backend.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it("advertises and invokes search_knowledge over SDK stdio", async () => {
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toEqual(["search_knowledge"]);
    const result = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "code review", topK: 1 },
    });
    expect(result.isError).not.toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify([hit]) },
    ]);
    expect(calls.at(-1)).toEqual({
      method: "POST",
      path: "/v1/knowledge/search",
      key: apiKey,
      groups: "engineering",
      body: { query: "code review", topK: 1 },
    });
  });

  it("rejects invalid input and does not allow caller-supplied groups", async () => {
    const count = calls.length;
    const invalid = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "test", topK: 21 },
    });
    expect(invalid.isError).toBe(true);
    const groups = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "test", topK: 1, groups: ["hr"] },
    });
    expect(groups.isError).toBe(true);
    expect(calls).toHaveLength(count);
  });

  it("reports upstream failures without returning backend details", async () => {
    const result = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "backend-failure" },
    });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: "Knowledge service returned HTTP 401." },
    ]);
    expect(JSON.stringify(result)).not.toContain("secret backend details");
  });

  it("reports malformed upstream results as errors", async () => {
    const result = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "bad-response" },
    });
    expect(result.isError).toBe(true);
  });

  it("does not forward the team key to redirected endpoints", async () => {
    const count = calls.length;
    const result = await client.callTool({
      name: "search_knowledge",
      arguments: { query: "redirect" },
    });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(count + 1);
  });

  it("supports the quiet npm entrypoint without corrupting stdio", async () => {
    const npm = process.env.npm_execpath;
    if (!npm) throw new Error("The npm script path is required for this test");
    const npmClient = new Client({ name: "npm-test-client", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [npm, "run", "--silent", "mcp"],
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        MCP_API_KEY: apiKey,
        MCP_USER_GROUPS: "engineering",
        MCP_KNOWLEDGE_URL: url,
        MCP_TIMEOUT_MS: "5000",
      },
      stderr: "pipe",
    });
    try {
      await npmClient.connect(transport);
      const result = await npmClient.callTool({
        name: "search_knowledge",
        arguments: { query: "npm entrypoint", topK: 1 },
      });
      expect(result.content).toEqual([
        { type: "text", text: JSON.stringify([hit]) },
      ]);
    } finally {
      await npmClient.close();
    }
  });
});
