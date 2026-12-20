import { config as loadEnv } from "dotenv";
import { ConfigService } from "@nestjs/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadMcpConfig } from "./config.js";

const hitSchema = z.object({
  chunk_id: z.string().uuid(),
  document_path: z.string(),
  title: z.string(),
  content: z.string(),
  score: z.number().finite(),
});

async function main(): Promise<void> {
  loadEnv({ quiet: true });
  const config = loadMcpConfig(new ConfigService());
  const server = new McpServer({
    name: "ai-platform-knowledge",
    version: "1.0.0",
  });
  server.registerTool(
    "search_knowledge",
    {
      description:
        "Search the knowledge base for chunks available to the configured user groups.",
      inputSchema: z
        .object({
          query: z.string().min(1).max(10000).describe("Search query"),
          topK: z
            .number()
            .int()
            .min(1)
            .max(20)
            .optional()
            .describe("Maximum number of results (default 5)"),
        })
        .strict(),
      annotations: { readOnlyHint: true },
    },
    async ({ query, topK }, extra) => {
      let response: Response;
      try {
        response = await fetch(new URL("v1/knowledge/search", config.url), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": config.apiKey,
            "x-user-groups": config.groups.join(","),
          },
          body: JSON.stringify({
            query,
            ...(topK === undefined ? {} : { topK }),
          }),
          redirect: "error",
          signal: AbortSignal.any([
            extra.signal,
            AbortSignal.timeout(config.timeoutMs),
          ]),
        });
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Knowledge service is unavailable or the request timed out.",
            },
          ],
        };
      }
      if (!response.ok) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Knowledge service returned HTTP ${response.status}.`,
            },
          ],
        };
      }
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        return {
          isError: true,
          content: [
            { type: "text", text: "Knowledge service returned invalid JSON." },
          ],
        };
      }
      const results = z.array(hitSchema).safeParse(data);
      if (!results.success) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Knowledge service returned an invalid response.",
            },
          ],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(results.data) }],
      };
    },
  );
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "MCP server failed to start",
  );
  process.exitCode = 1;
});
