# AI Platform Starter

A compact, production-oriented starting point for an internal AI platform. The
gateway and planned knowledge service help teams use AI through a shared
interface while keeping access controls and evaluation visible.

## Status

The gateway provides chat and embedding APIs, team keys, provider fallback,
per-team rate limits, usage accounting, and Swagger. The knowledge service,
MCP interface, and evaluations are not yet implemented.

## Requirements

- Node.js 22.22 or later within the Node 22 LTS line
- Docker with Compose

The project pins Node 22.22.0 in `.nvmrc` and enforces Node 22 at dependency
installation. With [nvm](https://github.com/nvm-sh/nvm), run `nvm install`
and `nvm use` in the project directory before using npm. Docker and CI also
use Node 22.

## Quickstart

For a deterministic local demo without external models or API keys:

```sh
cp .env.example .env
npm ci
PROVIDER_ORDER=fake docker compose up --build -d
npm run team:create -- demo
```

The last command prints the generated key **once**. Store it in a password
manager or keychain. Enter it without saving it in shell history:

```sh
read -rs TEAM_API_KEY; echo
curl http://localhost:3000/health
curl -s http://localhost:3000/v1/chat \
  -H "x-api-key: $TEAM_API_KEY" -H "content-type: application/json" \
  -d '{"model":"fake-model","messages":[{"role":"user","content":"Hello"}]}'
curl -s http://localhost:3000/v1/embeddings \
  -H "x-api-key: $TEAM_API_KEY" -H "content-type: application/json" \
  -d '{"model":"fake-model","input":["Hello"]}'
curl -s http://localhost:3000/v1/usage -H "x-api-key: $TEAM_API_KEY"
```

OpenAPI/Swagger is available at [http://localhost:3000/docs](http://localhost:3000/docs).
The fake provider is deterministic and is not an LLM.

The app waits for PostgreSQL and runs pending migrations on startup. A healthy
response is `{"status":"ok"}`; a database failure returns HTTP 503. Compose
uses local-only example credentials and binds published ports to localhost.
They are not suitable for a production deployment.

For local development outside the app container (with Ollama already running):

```sh
docker compose up -d db
npm run start:dev
```

Changing database credentials after creating the Compose volume does not
reconfigure the existing PostgreSQL database.

## Providers and pricing

`PROVIDER_ORDER` is a comma-separated priority list (`openai`, `ollama`,
`fake`). Each provider receives the same requested model; configure compatible
model names on every fallback provider. The gateway retries the next provider
on timeouts, connection failures, invalid upstream responses, or HTTP 5xx, but
not on HTTP 4xx. Each attempt is recorded. Failed attempts have unknown token
usage and cost (`null`), because a timed-out upstream may still charge.

`PROVIDER_PRICES` is a JSON object keyed by provider and exact model name. Its
`input` and `output` numbers are USD per **million** tokens. Configure prices
for the model on every provider in the order before making a request. Example:

```json
{
  "openai": { "your-model": { "input": 1.0, "output": 2.0 } },
  "ollama": { "your-model": { "input": 0, "output": 0 } }
}
```

These are illustrative prices, not current OpenAI prices. Review provider
pricing before use; model aliases, rounding to eight decimal places, and failed
requests mean this is an estimate, not a billing invoice. The example fake
prices are deliberately nonzero for demonstrating accounting.

For Ollama, install and start Ollama on the host, then run `ollama pull
llama3.2` and `ollama pull nomic-embed-text`. Set `PROVIDER_ORDER=ollama` and
use those model names. Compose reaches the host through
`OLLAMA_CONTAINER_BASE_URL`; an app running directly on the host uses
`OLLAMA_BASE_URL`. For OpenAI, add its actual model prices to
`PROVIDER_PRICES` and set `OPENAI_API_KEY` in the ignored `.env` file.
Use HTTPS for remote provider endpoints.

Team keys are generated with 32 random bytes; only a SHA-256 digest is stored.
Create a separate key per team with `npm run team:create -- <name>`. Usage
aggregation is restricted to the authenticated team. `from` is inclusive and
`to` is exclusive, both ISO 8601; totals are grouped by provider and model.
`unknown_usage` counts attempts whose token use and cost could not be measured.
Large token counts and USD totals are returned as decimal strings.

Rate limiting is per authenticated team across gateway endpoints, configured
with `RATE_LIMIT` and `RATE_LIMIT_TTL_MS`. The default throttler storage is
in-memory: limits reset on restart and are not shared across replicas. Use a
shared storage backend before deploying multiple instances.

## Development

```sh
npm run lint
npm run build
npm test
npm run test:e2e
```

The integration test requires a running Docker daemon and starts an isolated
`pgvector/pgvector:pg16` container with Testcontainers. It starts the real
compiled Nest app as a child process because Jest's ESM runtime cannot load
the CommonJS throttler's ESM Nest dependency on Node 22. No API keys are needed.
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
- **Provider abstraction:** Both providers expose the same chat and embedding
  contract; the deterministic fake exercises the gateway without network calls.
- **Fallback:** Only retryable upstream failures trigger fallback. Missing
  prices and client errors fail explicitly instead of causing unpriced calls.
- **Usage:** Every attempted provider is persisted. Failed attempts retain
  unknown usage rather than pretending that a timeout had no cost.

## Next steps

Implement the permission-aware knowledge service, MCP interface, and
deterministic evaluations in the subsequent phases. Before production, add
team-key rotation and revocation, stronger identity and authorization, shared
rate-limit storage, request body limits, and observability.
