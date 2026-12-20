# AI Platform Starter

A compact, production-oriented starting point for an internal AI platform. The
planned mini AI gateway and knowledge service will help teams use AI through a shared
interface while keeping access controls and evaluation visible.

## Status

Phase 1 provides the NestJS application skeleton, validated configuration, a
PostgreSQL connection, a pgvector migration, and a database-backed health
endpoint. Gateway, knowledge, MCP, and evaluation functionality are not yet
implemented.

## Requirements

- Node.js 22.22 or later within the Node 22 LTS line
- Docker with Compose

## Quickstart

```sh
docker compose up --build
curl http://localhost:3000/health
```

The app waits for PostgreSQL and runs pending migrations on startup. A healthy
response is `{"status":"ok"}`; a database failure returns HTTP 503. Compose
uses local-only example credentials and binds published ports to localhost.
They are not suitable for a production deployment.

For local development outside the app container:

```sh
cp .env.example .env
docker compose up -d db
npm ci
npm run start:dev
```

Changing database credentials after creating the Compose volume does not
reconfigure the existing PostgreSQL database.

## Development

```sh
npm run lint
npm run build
npm test
npm run test:e2e
```

The integration test requires a running Docker daemon and starts an isolated
`pgvector/pgvector:pg16` container with Testcontainers. No API keys are needed.
The CI workflow runs the same checks.

Migrations run automatically at application startup. To run or revert them
manually against the database specified by `.env` or environment variables:

```sh
npm run migration:run
npm run migration:revert
```

## Design decisions

- **TypeORM:** NestJS has direct integration for connection management and
  explicit migrations. We disable schema synchronization so database changes
  remain reviewable. The initial migration enables pgvector; application tables
  will be introduced with their features.
- **Health:** The health endpoint checks the database rather than reporting
  success when the application cannot reach it.
- **Configuration:** `@nestjs/config` validates required database settings and
  port ranges at startup. The example password is strictly for local use.

## Next steps

Implement the gateway, permission-aware knowledge service, MCP interface, and
deterministic evaluations in the subsequent phases.
