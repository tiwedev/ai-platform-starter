import "reflect-metadata";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { DataSource } from "typeorm";
import { AppModule } from "../app.module.js";
import type { AppConfig, ProviderName } from "../shared/config.js";
import type { Team } from "../gateway/auth.guard.js";
import { GatewayService } from "../gateway/gateway.service.js";
import { parseDocument } from "./chunking.js";
import { vectorParameter } from "./knowledge.service.js";

async function markdownFiles(root: string, dir = root): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Symbolic links are not supported: ${full}`);
    if (entry.isDirectory()) files.push(...(await markdownFiles(root, full)));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
      files.push(full);
  }
  return files.sort();
}

async function main(): Promise<void> {
  const directory = process.argv[2];
  if (!directory || process.argv.length !== 3)
    throw new Error("Usage: npm run ingest -- <directory>");
  const files = await markdownFiles(path.resolve(directory));
  if (!files.length) throw new Error("No Markdown files found");
  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const config = app.get(ConfigService<AppConfig, true>);
    const db = app.get(DataSource);
    const gateway = app.get(GatewayService);
    const teamName = process.env.KNOWLEDGE_INGEST_TEAM;
    if (!teamName)
      throw new Error("KNOWLEDGE_INGEST_TEAM must name an existing team");
    const teams: Team[] = await db.query(
      "SELECT id, name FROM teams WHERE name = $1",
      [teamName],
    );
    const team = teams[0];
    if (!team)
      throw new Error("KNOWLEDGE_INGEST_TEAM does not name an existing team");
    const model = config.get("KNOWLEDGE_EMBEDDING_MODEL", { infer: true });
    const prepared: Array<{
      path: string;
      title: string;
      groups: string[];
      chunks: Array<{
        content: string;
        vector: string;
        provider: ProviderName;
        dimensions: number;
      }>;
    }> = [];
    for (const file of files) {
      const relative = path
        .relative(path.resolve(directory), file)
        .split(path.sep)
        .join("/");
      const doc = parseDocument(
        await readFile(file, "utf8"),
        relative,
        config.get("KNOWLEDGE_CHUNK_SIZE", { infer: true }),
        config.get("KNOWLEDGE_CHUNK_OVERLAP", { infer: true }),
      );
      const chunks: (typeof prepared)[number]["chunks"] = [];
      for (let index = 0; index < doc.chunks.length; index += 50) {
        const batch = doc.chunks.slice(index, index + 50);
        const result = await gateway.embeddings(team, { model, input: batch });
        if (result.embeddings.length !== batch.length)
          throw new Error(`${relative}: unexpected embedding count`);
        for (const [position, content] of batch.entries()) {
          const vector = result.embeddings[position];
          if (!vector) throw new Error(`${relative}: missing embedding`);
          chunks.push({
            content,
            vector: vectorParameter(vector),
            provider: result.provider,
            dimensions: vector.length,
          });
        }
      }
      if (
        chunks.some(
          (chunk) =>
            chunk.provider !== chunks[0]?.provider ||
            chunk.dimensions !== chunks[0]?.dimensions,
        )
      ) {
        throw new Error(
          `${relative}: inconsistent embedding provider or dimensions`,
        );
      }
      prepared.push({
        path: relative,
        title: doc.title,
        groups: doc.groups,
        chunks,
      });
    }
    await db.transaction(async (manager) => {
      for (const doc of prepared) {
        const rows: { id: string }[] = await manager.query(
          `INSERT INTO documents (path, title, allowed_groups) VALUES ($1, $2, $3)
           ON CONFLICT (path) DO UPDATE SET title = EXCLUDED.title, allowed_groups = EXCLUDED.allowed_groups
           RETURNING id`,
          [doc.path, doc.title, doc.groups],
        );
        const id = rows[0]?.id;
        if (!id) throw new Error(`Failed to save ${doc.path}`);
        await manager.query("DELETE FROM chunks WHERE document_id = $1", [id]);
        for (const [position, chunk] of doc.chunks.entries()) {
          await manager.query(
            `INSERT INTO chunks (document_id, content, embedding, embedding_provider, embedding_model, position)
             VALUES ($1, $2, $3::vector, $4, $5, $6)`,
            [id, chunk.content, chunk.vector, chunk.provider, model, position],
          );
        }
      }
    });
    console.log(
      `Ingested ${prepared.length} documents and ${prepared.reduce((n, d) => n + d.chunks.length, 0)} chunks.`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
