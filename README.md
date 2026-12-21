# AI Platform Starter

A compact portfolio project for exploring an internal AI platform. It combines
an AI gateway, a permission aware knowledge service, an MCP tool, and retrieval
evaluations.

This project is a learning exercise and a technical feasibility study. It is
not intended as a production platform. The author is aware that real
deployments would use LightLLM as the model serving layer. This project keeps
the gateway small so its provider fallback, usage tracking, and access checks
are easy to inspect.

## What is included

The gateway offers chat and embeddings through OpenAI, Ollama, or a fake
provider. It supports team API keys, provider fallback, rate limits, usage
records, and a Swagger page.

The knowledge service ingests Markdown files with `allowed_groups` in their
frontmatter. It stores embeddings in PostgreSQL with pgvector. Search applies
the group filter in SQL before ranking results. The service also offers
answers with sources and an MCP tool named `search_knowledge`.

The evaluations exercise ingestion and the real search query with deterministic
test embeddings. They check retrieval metrics and access permissions without
calling an external model.

## Requirements

Use Node.js 22.22 and Docker Compose. With nvm, run `nvm install` and
`nvm use` in the project directory.

## Quick start

```sh
cp .env.example .env
npm ci
```

For a local demo without external model access, set these values in `.env`:

```ini
PROVIDER_ORDER=fake
KNOWLEDGE_EMBEDDING_MODEL=demo
KNOWLEDGE_CHAT_MODEL=demo
PROVIDER_PRICES='{"fake":{"demo":{"input":0,"output":0}}}'
```

Build the project first:

```sh
npm run build
```

Start the app in one terminal:

```sh
docker compose up
```

Once it is ready, use the `team:create` script with a team name and the `ingest`
script with the sample folder as input. Run them in another terminal. The
first script prints its API key once. Keep it somewhere secure. The fake
provider is useful for testing the API flow, but it does not produce meaningful
semantic search results.

The app is available at `http://localhost:3000`. Health is at `/health` and
Swagger is at `/docs`. The API includes `/v1/chat`, `/v1/embeddings`, `/v1/usage`,
`/v1/knowledge/search`, and `/v1/knowledge/ask`. Knowledge requests use the
team key and a header containing the caller groups.

## Providers

Set `PROVIDER_ORDER` in `.env` to `openai`, `ollama`, or `fake`, or list more
than one to configure fallback. OpenAI requires `OPENAI_API_KEY`. For Ollama,
install Ollama and download the chat and embedding models configured in `.env`.

Set model prices in `PROVIDER_PRICES`. Prices are USD per million tokens.
Fallback providers must support the requested model and have a price entry.

## Knowledge and access

Documents are Markdown files with a nonempty `allowed_groups` list in YAML
frontmatter. Run ingestion again after changing a document. Removed source
files are not removed from the database.

The user groups header is for demonstration only. Callers can claim groups,
so it is not user authentication. The MCP server uses a fixed group list from
its environment. A real deployment needs trusted identity and authorization.

To configure an MCP client, build the project and launch
`dist/mcp/main.js` as a stdio server. Provide `MCP_API_KEY` and
`MCP_USER_GROUPS`. The knowledge service must be running with documents
ingested. The MCP tool calls the existing search endpoint.

## Evaluations

Run `npm run eval` with Docker available. It starts a temporary pgvector
database, ingests the sample corpus, and evaluates 20 cases from
`evals/dataset.json`. Thresholds are in `evals/config.json`. A permission
violation or a score below threshold fails the run. The Markdown report is
written to `evals/report.md` and uploaded by CI.

The test embeddings use deterministic word hashing. This checks the search
flow and access filter, not the semantic quality of a real model.

## Development

```sh
npm run lint
npm run build
npm test
npm run test:e2e
npm run eval
```

The integration tests and evaluations require Docker. They use temporary
PostgreSQL databases and need no API keys.

## Design choices

The project uses TypeORM because it integrates with NestJS and supports
explicit database migrations. Schema synchronization is disabled so database
changes stay reviewable.
