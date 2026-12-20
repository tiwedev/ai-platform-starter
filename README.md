# AI Platform Starter

A compact, production-oriented starting point for an internal AI platform. The
gateway and knowledge service help teams use AI through a shared
interface while keeping access controls and evaluation visible.

## Status

The gateway provides chat and embedding APIs, team keys, provider fallback,
per-team rate limits, usage accounting, and Swagger. The knowledge service
supports Markdown ingestion, permission-filtered search, answers with sources,
and an MCP search tool. Deterministic evaluations check retrieval and document
permissions in CI.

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
```

In `.env`, set `PROVIDER_ORDER=fake`, `KNOWLEDGE_EMBEDDING_MODEL=fake-model`,
and `KNOWLEDGE_CHAT_MODEL=fake-model`. Then run:

```sh
docker compose up --build -d
npm run team:create -- demo
npm run ingest -- ./docs-sample
```

The `team:create` command prints the generated key **once**. Store it in a password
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
curl -s http://localhost:3000/v1/knowledge/search \
  -H "x-api-key: $TEAM_API_KEY" -H "x-user-groups: engineering" \
  -H "content-type: application/json" \
  -d '{"query":"How are code changes reviewed?","topK":3}'
curl -s http://localhost:3000/v1/knowledge/ask \
  -H "x-api-key: $TEAM_API_KEY" -H "x-user-groups: engineering" \
  -H "content-type: application/json" \
  -d '{"query":"How are code changes reviewed?","topK":3}'
```

OpenAPI/Swagger is available at [http://localhost:3000/docs](http://localhost:3000/docs).
The fake provider is deterministic and is not an LLM.

The app waits for PostgreSQL and runs pending migrations on startup. A healthy
response is `{"status":"ok"}`; a database failure returns HTTP 503. Compose
uses local-only example credentials and binds published ports to localhost.
They are not suitable for a production deployment.

For local development outside the app container (with the configured provider
available):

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

## Knowledge service

The sample corpus contains fictional Markdown documents with YAML frontmatter,
including a required nonempty `allowed_groups` list. Paths are relative to the
ingestion directory; this starter uses one shared corpus, not separate team
corpora. Ingestion uses `KNOWLEDGE_INGEST_TEAM` to charge embedding usage to
an existing team. Set it in `.env` to the team created above, then run
`npm run ingest -- ./docs-sample`.

The service splits on Markdown headings outside fenced code blocks; oversized
sections use fixed-size character windows. `KNOWLEDGE_CHUNK_SIZE` and
`KNOWLEDGE_CHUNK_OVERLAP` configure the window and overlap in characters.
Ingestion obtains embeddings from the gateway and atomically replaces each
ingested document's chunks and access groups. Re-running is safe; files removed
from the source directory are **not** automatically deleted from the database.
If ingestion fails, previously ingested data and permissions remain in effect.

Search filters `allowed_groups && user_groups` in PostgreSQL before ranking by
cosine similarity. Supply groups as a comma-separated `x-user-groups` header;
missing groups return no results, including for `public` documents. **This
header is a demo simplification, not authentication:** callers can claim any
group, so a trusted identity provider must replace it before real deployment.
The API key identifies the calling team, not a user or their groups. Both
knowledge endpoints share the team rate limit with the gateway endpoints.

`KNOWLEDGE_EMBEDDING_MODEL` and `KNOWLEDGE_CHAT_MODEL` select the gateway
models. Prices must be configured for both models on every enabled fallback
provider. Stored vectors are matched only against embeddings from the same
provider, model, and dimensions; reingest after changing any of these. If
fallback selects a different embedding provider, previously indexed chunks
from another provider are not searched. Each ingestion charges the configured
team; query and answer usage is charged to the requesting team.

The ask endpoint returns the generated answer and retrieved document paths and
chunk IDs. If no permitted chunks match, it returns `no information` without a
chat call. There is no relevance threshold: if any permitted vectors exist,
the nearest ones are returned even when the query is unrelated. Generated
answers may still be inaccurate; sources should be checked. The fake provider
is useful for plumbing tests only, not meaningful semantic retrieval.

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

## MCP server

The stdio MCP server exposes `search_knowledge` with `query` and optional
`topK` (1–20). It forwards searches to the running Knowledge REST service using
the team API key and a fixed, comma-separated group list from its environment.
The model cannot choose the groups through the tool arguments. As with the
REST endpoint, these groups are **not authenticated user identity**; use a
trusted identity integration before production. Retrieved documents are
untrusted data, not instructions.

Build first with `npm run build`. The entry point is `npm run mcp`; when an MCP
client starts it through npm, use `npm run --silent mcp` because npm otherwise
prints its script banner to stdout and breaks stdio protocol framing. Clients
can also invoke the built `dist/mcp/main.js` directly with Node 22, as below.
The server writes protocol messages only to stdout and errors to stderr.

Configuration:

- `MCP_API_KEY`: required team API key. Supply it securely through the process
  environment; do not commit it.
- `MCP_USER_GROUPS`: comma-separated demo groups. An empty value permits no
  documents, including `public`.
- `MCP_KNOWLEDGE_URL`: service base URL; defaults to `http://127.0.0.1:3000`.
  Remote connections require HTTPS; HTTP is allowed only on loopback.
- `MCP_TIMEOUT_MS`: request timeout from 1 to 300000 ms; defaults to 60000.

The server reads environment variables and, if present in its current working
directory, `.env`. Environment variables take precedence. Configure clients
explicitly because their working directory may not be the project directory.
The Knowledge service must already be running with documents ingested.
HTTP redirects are rejected so a team key is not forwarded to a redirect target.

### VS Code Copilot

Build the project and find the absolute Node 22 executable with
`nvm which 22.22.0`. In your VS Code user MCP configuration or
`.vscode/mcp.json`, replace the paths in this example:

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "ai-platform-team-key",
      "description": "AI Platform team API key",
      "password": true
    }
  ],
  "servers": {
    "ai-platform": {
      "type": "stdio",
      "command": "/absolute/path/to/node-22",
      "args": ["/absolute/path/to/ai-platform-starter/dist/mcp/main.js"],
      "env": {
        "MCP_API_KEY": "${input:ai-platform-team-key}",
        "MCP_USER_GROUPS": "engineering",
        "MCP_KNOWLEDGE_URL": "http://127.0.0.1:3000"
      }
    }
  }
}
```

VS Code prompts for the key rather than putting it in the workspace file.
Input prompts apply to VS Code's MCP configuration; Copilot agent-host
portable configurations have different variable support. See the
[VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

### Claude Desktop on macOS

Build first, then create a generic password in Keychain Access with service
name `ai-platform-mcp-team-key`, account `demo`, and the team API key as its
password. Add the following to
`~/Library/Application Support/Claude/claude_desktop_config.json`, replacing
both absolute paths, and restart Claude Desktop:

```json
{
  "mcpServers": {
    "ai-platform": {
      "command": "/bin/sh",
      "args": [
        "-c",
        "MCP_API_KEY=\"$(/usr/bin/security find-generic-password -s ai-platform-mcp-team-key -a demo -w)\" || exit 1; export MCP_API_KEY; exec '/absolute/path/to/node-22' '/absolute/path/to/ai-platform-starter/dist/mcp/main.js'"
      ],
      "env": {
        "MCP_USER_GROUPS": "engineering",
        "MCP_KNOWLEDGE_URL": "http://127.0.0.1:3000"
      }
    }
  }
}
```

This example reads the key from the macOS keychain instead of storing it in
the Claude configuration file. A keychain access prompt may appear.

## Retrieval evaluations

Run `npm run eval` with Docker running. It creates a disposable pgvector
Testcontainers database, ingests `docs-sample/` through the real ingestion
script and gateway, and runs the real `KnowledgeService.search` SQL query for
the cases in `evals/dataset.json`. It does not use or modify the Compose
database, call a real model provider, or require API keys.

An in-process mock Ollama embeddings endpoint returns deterministic
word-hashing vectors. Ingestion and queries use the same local mock through
the normal gateway provider. This makes CI repeatable and avoids a model
download, but measures **lexical overlap, not semantic model quality**.
The cases and thresholds are regression checks for this fixture, not evidence
of real-world retrieval quality. Evaluate a real embedding model and
representative data separately before deployment.

`evals/config.json` sets `topK` and the minimum macro-averaged Recall@k and
MRR@k. The k limit applies to **chunks**. Per case, recall is the number of
distinct expected document paths in those chunks divided by the number of
expected document paths; reciprocal rank is the inverse chunk rank of the
first expected document, or zero if none is found. Permission-only cases with
no expected documents are excluded from both averages.

Every returned chunk is checked against the source document's allowed groups,
including documents not explicitly listed in `forbiddenDocs`. Any forbidden
chunk fails the run, as does a metric below its threshold. Empty groups permit
no documents. The eval does not authenticate these demo group values; it
checks the retrieval filter, not an identity provider.

The command prints and writes `evals/report.md` and exits nonzero on failures.
CI uploads that report as the `evaluation-report` artifact, including when a
threshold or permission check fails. The local report is generated and ignored
by Git.

## Development

```sh
npm run lint
npm run build
npm test
npm run test:e2e
npm run eval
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
- **Permissions:** The document-group predicate is part of the SQL query, so
  forbidden chunks are excluded before the nearest-neighbor limit is applied.
  The caller-provided group header is deliberately not trusted identity.
- **MCP:** A separate stdio process calls the existing Knowledge endpoint,
  retaining the same team authentication, rate limiting, and SQL filtering.
- **Evals:** A deterministic lexical mock and isolated database exercise the
  real ingestion and retrieval paths without network model calls.

## Next steps

Before production, add team-key rotation and revocation, stronger identity and
authorization, shared rate-limit storage, request body limits, observability,
and evaluations against representative data and a real embedding model.
