import "reflect-metadata";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { DataSource } from "typeorm";

describe("Application (e2e)", () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let app: INestApplication | undefined;
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer("pgvector/pgvector:pg16").start();
    Object.assign(process.env, {
      NODE_ENV: "test",
      DB_HOST: postgres.getHost(),
      DB_PORT: String(postgres.getPort()),
      DB_USER: postgres.getUsername(),
      DB_PASSWORD: postgres.getPassword(),
      DB_NAME: postgres.getDatabase(),
    });
    const { AppModule } = await import("../src/app.module.js");
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await postgres?.stop();
    process.env = originalEnv;
  });

  it("runs the vector migration and serves health", async () => {
    if (!app) throw new Error("Application did not start");
    await request(app.getHttpServer())
      .get("/health")
      .expect(200)
      .expect({ status: "ok" });
    const dataSource = app.get(DataSource);
    const extensions: { extname: string }[] = await dataSource.query(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'",
    );
    expect(extensions).toEqual([{ extname: "vector" }]);
  });
});
