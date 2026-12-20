import "reflect-metadata";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { NestFactory } from "@nestjs/core";
import { DataSource } from "typeorm";
import { z } from "zod";
import { hashApiKey } from "../gateway/auth.guard.js";
import type { Team } from "../gateway/auth.guard.js";
import { parseDocument } from "../knowledge/chunking.js";
import { KnowledgeService } from "../knowledge/knowledge.service.js";
import {
  configSchema,
  datasetSchema,
  evaluateCase,
  renderReport,
  summarize,
  validateDataset,
} from "./evaluation.js";
import type { Corpus } from "./evaluation.js";

const execFileAsync = promisify(execFile);
const reportPath = "evals/report.md";
const model = "eval-lexical-v1";
const stopWords = new Set([
  "a",
  "an",
  "and",
  "are",
  "at",
  "be",
  "does",
  "do",
  "for",
  "from",
  "how",
  "in",
  "is",
  "of",
  "on",
  "or",
  "the",
  "to",
  "what",
  "when",
  "who",
  "with",
]);

function embedding(text: string): number[] {
  const vector = Array<number>(2049).fill(0);
  vector[0] = 0.01;
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (stopWords.has(word)) continue;
    const term = word.length > 4 ? word.replace(/(ing|ed|s)$/, "") : word;
    let hash = 2166136261;
    for (const character of term) {
      hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    }
    const index = 1 + ((hash >>> 0) % 2048);
    vector[index] = (vector[index] ?? 0) + 1;
  }
  return vector;
}

async function corpusFromFiles(root: string, dir = root): Promise<Corpus> {
  const corpus: Corpus = new Map();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Symbolic links are not supported: ${full}`);
    if (entry.isDirectory()) {
      for (const [file, groups] of await corpusFromFiles(root, full))
        corpus.set(file, groups);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      const relative = path.relative(root, full).split(path.sep).join("/");
      const doc = parseDocument(
        await readFile(full, "utf8"),
        relative,
        800,
        100,
      );
      corpus.set(relative, doc.groups);
    }
  }
  return corpus;
}

async function main(): Promise<void> {
  const dataset = datasetSchema.parse(
    JSON.parse(await readFile("evals/dataset.json", "utf8")),
  );
  const config = configSchema.parse(
    JSON.parse(await readFile("evals/config.json", "utf8")),
  );
  const corpus = await corpusFromFiles(path.resolve("docs-sample"));
  validateDataset(dataset, corpus);

  const server = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/api/embed") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      let payload: unknown;
      try {
        payload = JSON.parse(body);
      } catch {
        response.writeHead(400).end("Invalid JSON");
        return;
      }
      const parsed = z
        .object({ model: z.literal(model), input: z.array(z.string()) })
        .safeParse(payload);
      if (!parsed.success) {
        response.writeHead(400).end("Invalid embedding request");
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          embeddings: parsed.data.input.map(embedding),
          prompt_eval_count: parsed.data.input.reduce(
            (total, text) => total + text.length,
            0,
          ),
        }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const port = (server.address() as AddressInfo).port;
    const postgres = await new PostgreSqlContainer(
      "pgvector/pgvector:pg16",
    ).start();
    try {
      Object.assign(process.env, {
        NODE_ENV: "test",
        PORT: "3000",
        DB_HOST: postgres.getHost(),
        DB_PORT: String(postgres.getPort()),
        DB_USER: postgres.getUsername(),
        DB_PASSWORD: postgres.getPassword(),
        DB_NAME: postgres.getDatabase(),
        PROVIDER_ORDER: "ollama",
        PROVIDER_PRICES: JSON.stringify({
          ollama: { [model]: { input: 0, output: 0 } },
        }),
        OPENAI_API_KEY: "",
        OPENAI_BASE_URL: "https://api.openai.com/v1",
        OLLAMA_BASE_URL: `http://127.0.0.1:${port}`,
        PROVIDER_TIMEOUT_MS: "30000",
        RATE_LIMIT: "1000",
        RATE_LIMIT_TTL_MS: "60000",
        KNOWLEDGE_EMBEDDING_MODEL: model,
        KNOWLEDGE_CHAT_MODEL: model,
        KNOWLEDGE_CHUNK_SIZE: "800",
        KNOWLEDGE_CHUNK_OVERLAP: "100",
        KNOWLEDGE_INGEST_TEAM: "eval",
      });
      const { AppModule } = await import("../app.module.js");
      const app = await NestFactory.createApplicationContext(AppModule, {
        logger: false,
        abortOnError: false,
      });
      try {
        const db = app.get(DataSource);
        const rows: Team[] = await db.query(
          "INSERT INTO teams (name, api_key_hash) VALUES ($1, $2) RETURNING id, name",
          ["eval", hashApiKey(`ak_${"e".repeat(43)}`)],
        );
        const team = rows[0];
        if (!team) throw new Error("Could not create evaluation team");
        await execFileAsync(
          process.execPath,
          ["dist/knowledge/ingest.js", "docs-sample"],
          { env: process.env, timeout: 120000, maxBuffer: 10 * 1024 * 1024 },
        );
        const indexed: { path: string; allowed_groups: string[] }[] =
          await db.query("SELECT path, allowed_groups FROM documents");
        if (indexed.length !== corpus.size)
          throw new Error("Indexed corpus does not match source documents");
        for (const doc of indexed) {
          const expected = corpus.get(doc.path);
          if (
            !expected ||
            expected.length !== doc.allowed_groups.length ||
            !expected.every((group) => doc.allowed_groups.includes(group))
          )
            throw new Error(`Indexed permissions differ for ${doc.path}`);
        }
        const knowledge = app.get(KnowledgeService);
        const results = [];
        for (const test of dataset) {
          const hits = await knowledge.search(
            team,
            test.userGroups,
            test.question,
            config.topK,
          );
          if (hits.length > config.topK)
            throw new Error("Search returned more than topK chunks");
          results.push(
            evaluateCase(
              test,
              hits.map((hit) => hit.document_path),
              corpus,
            ),
          );
        }
        const report = renderReport(results, config);
        await writeFile(reportPath, report);
        console.log(report);
        if (!summarize(results, config).passed) process.exitCode = 1;
      } finally {
        await app.close();
      }
    } finally {
      await postgres.stop();
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

main().catch(async (error: unknown) => {
  console.error("Evaluation failed:", error);
  try {
    await writeFile(
      reportPath,
      "# Knowledge retrieval evaluation\n\nStatus: **ERROR**\n\nThe evaluation could not complete. See the run logs.\n",
    );
  } catch (reportError) {
    console.error("Could not write evaluation report:", reportError);
  }
  process.exitCode = 1;
});
