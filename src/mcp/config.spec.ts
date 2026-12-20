import { describe, expect, it } from "@jest/globals";
import { ConfigService } from "@nestjs/config";
import { loadMcpConfig } from "./config.js";

const key = `ak_${"a".repeat(43)}`;
const settings = (overrides: Record<string, string>) =>
  new ConfigService({
    MCP_API_KEY: key,
    MCP_USER_GROUPS: "",
    MCP_KNOWLEDGE_URL: "http://127.0.0.1:3000",
    MCP_TIMEOUT_MS: "60000",
    ...overrides,
  });

describe("MCP configuration", () => {
  it("normalizes the URL and group names", () => {
    const config = settings({
      MCP_USER_GROUPS: "engineering, hr,engineering",
      MCP_KNOWLEDGE_URL: "http://127.0.0.1:3000",
      MCP_TIMEOUT_MS: "1000",
    });
    expect(loadMcpConfig(config)).toEqual({
      apiKey: key,
      groups: ["engineering", "hr"],
      url: "http://127.0.0.1:3000/",
      timeoutMs: 1000,
    });
  });

  it("rejects malformed keys, groups and insecure remote URLs", () => {
    expect(() => loadMcpConfig(settings({ MCP_API_KEY: "invalid" }))).toThrow(
      "MCP_API_KEY",
    );
    expect(() =>
      loadMcpConfig(settings({ MCP_USER_GROUPS: "engineering," })),
    ).toThrow("MCP_USER_GROUPS");
    expect(() =>
      loadMcpConfig(settings({ MCP_KNOWLEDGE_URL: "http://example.com" })),
    ).toThrow("MCP_KNOWLEDGE_URL");
  });

  it("rejects credentials in URLs and invalid timeout values", () => {
    expect(() =>
      loadMcpConfig(
        settings({
          MCP_KNOWLEDGE_URL: "https://user:password@example.com",
        }),
      ),
    ).toThrow("MCP_KNOWLEDGE_URL");
    expect(() =>
      loadMcpConfig(
        settings({
          MCP_TIMEOUT_MS: "0",
        }),
      ),
    ).toThrow("MCP_TIMEOUT_MS");
  });
});
