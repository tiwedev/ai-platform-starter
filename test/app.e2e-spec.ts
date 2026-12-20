import "reflect-metadata";
import { spawn } from "node:child_process";
import { execFile } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { DataSource } from "typeorm";
import { hashApiKey } from "../src/gateway/auth.guard.js";

const key = `ak_${"a".repeat(43)}`;
const otherKey = `ak_${"b".repeat(43)}`;
const limitedKey = `ak_${"c".repeat(43)}`;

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
      .get("/v1/usage")
      .set("x-api-key", limitedKey)
      .expect(429);
  });
});
