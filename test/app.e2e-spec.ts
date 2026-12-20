import "reflect-metadata";
import { spawn } from "node:child_process";
import { execFile } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { DataSource } from "typeorm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { hashApiKey } from "../src/gateway/auth.guard.js";
import { FakeProvider } from "../src/gateway/providers/fake.provider.js";

const key = `ak_${"a".repeat(43)}`;
const otherKey = `ak_${"b".repeat(43)}`;
const limitedKey = `ak_${"c".repeat(43)}`;
const searchKey = `ak_${"e".repeat(43)}`;
const askKey = `ak_${"f".repeat(43)}`;
const mcpKey = `ak_${"g".repeat(43)}`;

describe("Application (e2e)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let db: DataSource | undefined;
  let app: ChildProcess | undefined;
  let baseUrl: string;
  let logs = "";

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer("pgvector/pgvector:pg16").start();
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Cannot allocate test port");
    const port = address.port;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    baseUrl = `http://127.0.0.1:${port}`;
    app = spawn(process.execPath, ["dist/main.js"], {
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(port),
        DB_HOST: postgres.getHost(),
        DB_PORT: String(postgres.getPort()),
        DB_USER: postgres.getUsername(),
        DB_PASSWORD: postgres.getPassword(),
        DB_NAME: postgres.getDatabase(),
        PROVIDER_ORDER: "fake",
        PROVIDER_PRICES: '{"fake":{"fake-model":{"input":1,"output":2}}}',
        RATE_LIMIT: "3",
        RATE_LIMIT_TTL_MS: "60000",
        KNOWLEDGE_EMBEDDING_MODEL: "fake-model",
        KNOWLEDGE_CHAT_MODEL: "fake-model",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    app.stdout?.on("data", (chunk: Buffer) => {
      logs += chunk.toString();
    });
    app.stderr?.on("data", (chunk: Buffer) => {
      logs += chunk.toString();
    });
    const deadline = Date.now() + 30000;
    let healthy = false;
    while (Date.now() < deadline) {
      if (app.exitCode !== null) throw new Error(`Application exited: ${logs}`);
      try {
        const response = await fetch(`${baseUrl}/health`);
        if (response.ok) {
          healthy = true;
          break;
        }
      } catch {
        // Wait until the child server is listening.
      }
      await sleep(100);
    }
    if (!healthy)
      throw new Error(`Application did not become healthy: ${logs}`);
    db = new DataSource({ type: "postgres", url: postgres.getConnectionUri() });
    await db.initialize();
    await db.query(
      "INSERT INTO teams (name, api_key_hash) VALUES ($1, $2), ($3, $4), ($5, $6)",
      [
        "alpha",
        hashApiKey(key),
        "beta",
        hashApiKey(otherKey),
        "limited",
        hashApiKey(limitedKey),
      ],
    );
    await db.query("INSERT INTO teams (name, api_key_hash) VALUES ($1, $2)", [
      "mcp",
      hashApiKey(mcpKey),
    ]);
    await db.query(
      "INSERT INTO teams (name, api_key_hash) VALUES ($1, $2), ($3, $4)",
      [
        "knowledge-search",
        hashApiKey(searchKey),
        "knowledge-ask",
        hashApiKey(askKey),
      ],
    );
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (app && app.exitCode === null) {
      const child = app;
      const exited = new Promise<void>((resolve) =>
        child.once("exit", () => resolve()),
      );
      child.kill("SIGTERM");
      await exited;
    }
    await postgres?.stop();
  });

  it("runs migrations and serves health and Swagger", async () => {
    await request(baseUrl).get("/health").expect(200).expect({ status: "ok" });
    await request(baseUrl).get("/docs").expect(200);
    const spec = await request(baseUrl).get("/docs-json").expect(200);
    expect(
      spec.body.paths["/v1/chat"].post.responses["200"].content[
        "application/json"
      ].schema,
    ).toEqual({ $ref: "#/components/schemas/ChatResponseDto" });
    const extensions: { extname: string }[] = await db!.query(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'",
    );
    expect(extensions).toEqual([{ extname: "vector" }]);
  });

  it("persists chat usage and exposes only the authenticated team's aggregate", async () => {
    const response = await request(baseUrl)
      .post("/v1/chat")
      .set("x-api-key", key)
      .send({
        model: "fake-model",
        messages: [{ role: "user", content: "hello" }],
      })
      .expect(200);
    expect(response.body).toMatchObject({
      provider: "fake",
      model: "fake-model",
      content: "Fake response: hello",
      usage: { promptTokens: 5, completionTokens: 20 },
      costUsd: 0.000045,
    });
    const rows: {
      prompt_tokens: number;
      completion_tokens: number;
      status: number;
    }[] = await db!.query(
      "SELECT prompt_tokens, completion_tokens, status FROM usage_events",
    );
    expect(rows).toEqual([
      { prompt_tokens: 5, completion_tokens: 20, status: 200 },
    ]);
    const usage = await request(baseUrl)
      .get("/v1/usage?team=alpha")
      .set("x-api-key", key)
      .expect(200);
    expect(usage.body).toEqual([
      expect.objectContaining({
        provider: "fake",
        model: "fake-model",
        requests: 1,
        prompt_tokens: "5",
        completion_tokens: "20",
        cost_usd: "0.00004500",
      }),
    ]);
    await request(baseUrl)
      .get("/v1/usage?team=alpha")
      .set("x-api-key", otherKey)
      .expect(403);
  });

  it("rejects missing and invalid keys and validates requests", async () => {
    await request(baseUrl).get("/v1/usage").expect(401);
    await request(baseUrl)
      .get("/v1/usage")
      .set("x-api-key", `ak_${"d".repeat(43)}`)
      .expect(401);
    await request(baseUrl)
      .post("/v1/chat")
      .set("x-api-key", otherKey)
      .send({ model: "fake-model", messages: [] })
      .expect(400);
  });

  it("creates a team with a generated key that authenticates", async () => {
    if (!postgres) throw new Error("Database did not start");
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["dist/gateway/create-team.js", "delta"],
      {
        env: {
          ...process.env,
          NODE_ENV: "test",
          DB_HOST: postgres.getHost(),
          DB_PORT: String(postgres.getPort()),
          DB_USER: postgres.getUsername(),
          DB_PASSWORD: postgres.getPassword(),
          DB_NAME: postgres.getDatabase(),
          PROVIDER_ORDER: "fake",
        },
      },
    );
    const generated = stdout.match(/ak_[A-Za-z0-9_-]{43}/)?.[0];
    if (!generated) throw new Error("Team creation did not output a key");
    const rows: { api_key_hash: string }[] = await db!.query(
      "SELECT api_key_hash FROM teams WHERE name = $1",
      ["delta"],
    );
    expect(rows).toEqual([{ api_key_hash: hashApiKey(generated) }]);
    await request(baseUrl)
      .get("/v1/usage")
      .set("x-api-key", generated)
      .expect(200)
      .expect([]);
  });

  it("generates embeddings and rate limits a team across endpoints", async () => {
    const result = await request(baseUrl)
      .post("/v1/embeddings")
      .set("x-api-key", limitedKey)
      .send({ model: "fake-model", input: ["hello"] })
      .expect(200);
    expect(result.body.embeddings).toHaveLength(1);
    await request(baseUrl)
      .get("/v1/usage")
      .set("x-api-key", limitedKey)
      .expect(200);
    await request(baseUrl)
      .get("/v1/usage")
      .set("x-api-key", limitedKey)
      .expect(200);
    await request(baseUrl)
      .post("/v1/knowledge/search")
      .set("x-api-key", limitedKey)
      .set("x-user-groups", "public")
      .send({ query: "hello" })
      .expect(429);
  });

  it("ingests fictional Markdown through the gateway and can reingest it", async () => {
    if (!postgres || !db) throw new Error("Database did not start");
    const env = {
      ...process.env,
      NODE_ENV: "test",
      DB_HOST: postgres.getHost(),
      DB_PORT: String(postgres.getPort()),
      DB_USER: postgres.getUsername(),
      DB_PASSWORD: postgres.getPassword(),
      DB_NAME: postgres.getDatabase(),
      PROVIDER_ORDER: "fake",
      PROVIDER_PRICES: '{"fake":{"fake-model":{"input":1,"output":2}}}',
      KNOWLEDGE_EMBEDDING_MODEL: "fake-model",
      KNOWLEDGE_INGEST_TEAM: "knowledge-search",
    };
    const execute = () =>
      promisify(execFile)(
        process.execPath,
        ["dist/knowledge/ingest.js", "./docs-sample"],
        { env },
      );
    await execute();
    const rows: { documents: string; chunks: string }[] = await db.query(
      "SELECT (SELECT count(*) FROM documents) AS documents, (SELECT count(*) FROM chunks) AS chunks",
    );
    expect(rows[0]?.documents).toBe("12");
    expect(Number(rows[0]?.chunks)).toBeGreaterThanOrEqual(12);
    await execute();
    const repeated: { documents: string; chunks: string }[] = await db.query(
      "SELECT (SELECT count(*) FROM documents) AS documents, (SELECT count(*) FROM chunks) AS chunks",
    );
    expect(repeated).toEqual(rows);
  });

  it("replaces permissions on reingestion and preserves data on invalid input", async () => {
    if (!postgres || !db) throw new Error("Database did not start");
    const dir = await mkdtemp(path.join(tmpdir(), "knowledge-ingest-"));
    const filename = path.join(dir, "policy.md");
    const env = {
      ...process.env,
      NODE_ENV: "test",
      DB_HOST: postgres.getHost(),
      DB_PORT: String(postgres.getPort()),
      DB_USER: postgres.getUsername(),
      DB_PASSWORD: postgres.getPassword(),
      DB_NAME: postgres.getDatabase(),
      PROVIDER_ORDER: "fake",
      PROVIDER_PRICES: '{"fake":{"fake-model":{"input":1,"output":2}}}',
      KNOWLEDGE_EMBEDDING_MODEL: "fake-model",
      KNOWLEDGE_INGEST_TEAM: "knowledge-search",
    };
    const ingest = () =>
      promisify(execFile)(process.execPath, ["dist/knowledge/ingest.js", dir], {
        env,
      });
    try {
      await writeFile(
        filename,
        "---\nallowed_groups: [public]\n---\n# Policy\nOriginal",
      );
      await ingest();
      await writeFile(
        filename,
        "---\nallowed_groups: [hr]\n---\n# Policy\nRevised",
      );
      await ingest();
      const readDocument = () =>
        db!.query(
          `SELECT d.allowed_groups, c.content FROM documents d JOIN chunks c ON c.document_id = d.id
         WHERE d.path = 'policy.md' ORDER BY c.position`,
        ) as Promise<{ allowed_groups: string[]; content: string }[]>;
      const saved = await readDocument();
      expect(saved).toEqual([
        { allowed_groups: ["hr"], content: "# Policy\nRevised" },
      ]);
      await writeFile(
        filename,
        "---\nallowed_groups: []\n---\n# Policy\nInvalid",
      );
      await expect(ingest()).rejects.toThrow();
      expect(await readDocument()).toEqual(saved);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("filters forbidden HR chunks in SQL before similarity ranking", async () => {
    if (!db) throw new Error("Database did not start");
    const question = "sensitive hr payroll and private compensation";
    const embedding = (
      await new FakeProvider().embeddings({
        model: "fake-model",
        input: [question],
      })
    ).embeddings[0];
    if (!embedding) throw new Error("Missing test embedding");
    const documents: { id: string; path: string }[] = await db.query(
      `INSERT INTO documents (path, title, allowed_groups)
       VALUES ('test/hr.md', 'Private HR', ARRAY['hr']), ('test/engineering.md', 'Engineering', ARRAY['engtest']),
              ('test/other-provider.md', 'Other provider', ARRAY['engtest']),
              ('test/other-model.md', 'Other model', ARRAY['engtest']),
              ('test/other-dimension.md', 'Other dimension', ARRAY['engtest'])
       RETURNING id, path`,
    );
    const hr = documents.find((doc) => doc.path === "test/hr.md");
    const engineering = documents.find(
      (doc) => doc.path === "test/engineering.md",
    );
    const otherProvider = documents.find(
      (doc) => doc.path === "test/other-provider.md",
    );
    const otherModel = documents.find(
      (doc) => doc.path === "test/other-model.md",
    );
    const otherDimension = documents.find(
      (doc) => doc.path === "test/other-dimension.md",
    );
    if (!hr || !engineering || !otherProvider || !otherModel || !otherDimension)
      throw new Error("Missing test documents");
    await db.query(
      `INSERT INTO chunks (document_id, content, embedding, embedding_provider, embedding_model, position)
       VALUES ($1, 'secret HR chunk', $2::vector, 'fake', 'fake-model', 0),
              ($3, 'permitted engineering chunk', '[1,0,0,0,0,0,0,0]'::vector, 'fake', 'fake-model', 0),
              ($4, 'different provider', $2::vector, 'ollama', 'fake-model', 0),
              ($5, 'different model', $2::vector, 'fake', 'another-model', 0),
              ($6, 'different dimension', '[1,2,3]'::vector, 'fake', 'fake-model', 0)`,
      [
        hr.id,
        `[${embedding.join(",")}]`,
        engineering.id,
        otherProvider.id,
        otherModel.id,
        otherDimension.id,
      ],
    );
    const noHr = await request(baseUrl)
      .post("/v1/knowledge/search")
      .set("x-api-key", searchKey)
      .set("x-user-groups", "engtest")
      .send({ query: question, topK: 1 })
      .expect(200);
    expect(noHr.body).toHaveLength(1);
    expect(noHr.body[0]).toMatchObject({
      document_path: "test/engineering.md",
    });
    expect(JSON.stringify(noHr.body)).not.toContain("secret HR chunk");
    const hrAllowed = await request(baseUrl)
      .post("/v1/knowledge/search")
      .set("x-api-key", searchKey)
      .set("x-user-groups", "engtest,hr")
      .send({ query: question, topK: 1 })
      .expect(200);
    expect(hrAllowed.body[0]).toMatchObject({ document_path: "test/hr.md" });
    await request(baseUrl)
      .post("/v1/knowledge/search")
      .set("x-api-key", searchKey)
      .set("x-user-groups", "engtest,")
      .send({ query: question })
      .expect(400);
  });

  it("answers only with permitted sources and refuses when no group is supplied", async () => {
    await request(baseUrl)
      .post("/v1/knowledge/search")
      .send({ query: "What is the policy?" })
      .expect(401);
    const empty = await request(baseUrl)
      .post("/v1/knowledge/ask")
      .set("x-api-key", askKey)
      .send({ query: "What is the policy?" })
      .expect(200);
    expect(empty.body).toEqual({ answer: "no information", sources: [] });
    const noMatches = await request(baseUrl)
      .post("/v1/knowledge/ask")
      .set("x-api-key", askKey)
      .set("x-user-groups", "not-a-group")
      .send({ query: "What is the policy?" })
      .expect(200);
    expect(noMatches.body).toEqual({ answer: "no information", sources: [] });
    const answer = await request(baseUrl)
      .post("/v1/knowledge/ask")
      .set("x-api-key", askKey)
      .set("x-user-groups", "engtest")
      .send({ query: "sensitive hr payroll and private compensation", topK: 1 })
      .expect(200);
    expect(answer.body.sources).toEqual([
      expect.objectContaining({
        documentPath: "test/engineering.md",
        chunkId: expect.any(String),
      }),
    ]);
    expect(answer.body.answer).not.toContain("secret HR chunk");
  });

  it("uses configured MCP groups for the real permission-filtered knowledge service", async () => {
    const search = async (groups: string) => {
      const client = new Client({ name: "e2e-client", version: "1.0.0" });
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: ["dist/mcp/main.js"],
        env: {
          MCP_API_KEY: mcpKey,
          MCP_USER_GROUPS: groups,
          MCP_KNOWLEDGE_URL: baseUrl,
          MCP_TIMEOUT_MS: "10000",
        },
        stderr: "pipe",
      });
      try {
        await client.connect(transport);
        const result = await client.callTool({
          name: "search_knowledge",
          arguments: {
            query: "sensitive hr payroll and private compensation",
            topK: 1,
          },
        });
        expect(result.isError).not.toBe(true);
        if (
          !Array.isArray(result.content) ||
          result.content[0]?.type !== "text" ||
          typeof result.content[0].text !== "string"
        ) {
          throw new Error("Missing MCP search content");
        }
        return JSON.parse(result.content[0].text) as {
          document_path: string;
          content: string;
        }[];
      } finally {
        await client.close();
      }
    };
    const engineering = await search("engtest");
    expect(engineering).toEqual([
      expect.objectContaining({ document_path: "test/engineering.md" }),
    ]);
    expect(JSON.stringify(engineering)).not.toContain("secret HR chunk");
    const hr = await search("engtest,hr");
    expect(hr).toEqual([
      expect.objectContaining({ document_path: "test/hr.md" }),
    ]);
    expect(await search("")).toEqual([]);
  });
});
