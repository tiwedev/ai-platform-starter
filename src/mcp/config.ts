import { ConfigService } from "@nestjs/config";
import { parseUserGroups } from "../shared/user-groups.js";

export interface McpConfig {
  url: string;
  apiKey: string;
  groups: string[];
  timeoutMs: number;
}

export function loadMcpConfig(config: ConfigService): McpConfig {
  const apiKey = config.get<string>("MCP_API_KEY");
  if (!apiKey || !/^ak_[A-Za-z0-9_-]{43}$/.test(apiKey)) {
    throw new Error("MCP_API_KEY must be a valid team API key");
  }
  const groups = parseUserGroups(config.get<string>("MCP_USER_GROUPS"));
  if (!groups)
    throw new Error(
      "MCP_USER_GROUPS must be a comma-separated list of valid groups",
    );
  const address =
    config.get<string>("MCP_KNOWLEDGE_URL") ?? "http://127.0.0.1:3000";
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("MCP_KNOWLEDGE_URL must be a valid URL");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !(url.protocol === "https:" || (url.protocol === "http:" && loopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "MCP_KNOWLEDGE_URL must use HTTPS or loopback HTTP and contain no credentials, query, or fragment",
    );
  }
  const rawTimeout = config.get<string>("MCP_TIMEOUT_MS") ?? "60000";
  if (
    !/^[1-9]\d*$/.test(rawTimeout) ||
    !Number.isSafeInteger(Number(rawTimeout)) ||
    Number(rawTimeout) > 300000
  ) {
    throw new Error("MCP_TIMEOUT_MS must be an integer between 1 and 300000");
  }
  return {
    url: `${url.href.replace(/\/+$/, "")}/`,
    apiKey,
    groups,
    timeoutMs: Number(rawTimeout),
  };
}
