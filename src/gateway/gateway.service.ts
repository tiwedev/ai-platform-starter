import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDataSource } from "@nestjs/typeorm";
import type { DataSource } from "typeorm";
import type {
  AppConfig,
  ProviderName,
  ProviderPrices,
} from "../shared/config.js";
import type { Team } from "./auth.guard.js";
import type {
  ChatInput,
  ChatResult,
  EmbeddingInput,
  EmbeddingResult,
  LlmProvider,
  Usage,
} from "./providers/provider.js";
import { ProviderError } from "./providers/provider.js";
import { FakeProvider } from "./providers/fake.provider.js";
import { OllamaProvider } from "./providers/ollama.provider.js";
import { OpenAiProvider } from "./providers/openai.provider.js";
import type { UsageQueryDto } from "./dto.js";

export function calculateCost(
  usage: Usage,
  price: { input: number; output: number },
): number {
  return (
    (usage.promptTokens * price.input + usage.completionTokens * price.output) /
    1_000_000
  );
}

function priceFor(
  prices: ProviderPrices,
  provider: ProviderName,
  model: string,
) {
  const models = prices[provider];
  return models && Object.hasOwn(models, model) ? models[model] : undefined;
}

@Injectable()
export class GatewayService {
  private readonly logger = new Logger(GatewayService.name);
  private readonly providers: Record<ProviderName, LlmProvider>;

  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    @InjectDataSource() private readonly dataSource: DataSource,
    openai: OpenAiProvider,
    ollama: OllamaProvider,
    fake: FakeProvider,
  ) {
    this.providers = { openai, ollama, fake };
  }

  async chat(
    team: Team,
    input: ChatInput,
  ): Promise<
    ChatResult & { provider: ProviderName; model: string; costUsd: number }
  > {
    return this.execute(team, input.model, (provider) => provider.chat(input));
  }

  async embeddings(
    team: Team,
    input: EmbeddingInput,
  ): Promise<
    EmbeddingResult & { provider: ProviderName; model: string; costUsd: number }
  > {
    return this.execute(team, input.model, (provider) =>
      provider.embeddings(input),
    );
  }

  private async execute<T extends { usage: Usage }>(
    team: Team,
    model: string,
    operation: (provider: LlmProvider) => Promise<T>,
  ): Promise<T & { provider: ProviderName; model: string; costUsd: number }> {
    const order = this.config.get("PROVIDER_ORDER", { infer: true });
    const prices: ProviderPrices = this.config.get("PROVIDER_PRICES", {
      infer: true,
    });
    for (const name of order) {
      if (!priceFor(prices, name, model)) {
        throw new BadRequestException(
          `No price configured for ${name}/${model}`,
        );
      }
    }
    for (const name of order) {
      const start = performance.now();
      let result: T;
      try {
        result = await operation(this.providers[name]);
      } catch (error) {
        const latency = Math.round(performance.now() - start);
        if (!(error instanceof ProviderError)) {
          this.logger.error(
            `team=${team.id} provider=${name} model=${model} status=500 latency_ms=${latency}`,
          );
          await this.record(team, name, model, null, null, latency, 500);
          throw error;
        }
        this.logger.warn(
          `team=${team.id} provider=${name} model=${model} status=${error.status} latency_ms=${latency}`,
        );
        await this.record(team, name, model, null, null, latency, error.status);
        if (!error.retryable)
          throw new HttpException(error.message, error.status);
        continue;
      }
      const latency = Math.round(performance.now() - start);
      const price = priceFor(prices, name, model);
      if (!price) throw new Error("Missing validated provider price");
      const costUsd = Number(calculateCost(result.usage, price).toFixed(8));
      this.logger.log(
        `team=${team.id} provider=${name} model=${model} status=200 latency_ms=${latency}`,
      );
      await this.record(team, name, model, result.usage, costUsd, latency, 200);
      return { ...result, provider: name, model, costUsd };
    }
    throw new ServiceUnavailableException("All providers failed");
  }

  private async record(
    team: Team,
    provider: ProviderName,
    model: string,
    usage: Usage | null,
    cost: number | null,
    latency: number,
    status: number,
  ): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO usage_events (team_id, provider, model, prompt_tokens, completion_tokens, cost_usd, latency_ms, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        team.id,
        provider,
        model,
        usage?.promptTokens ?? null,
        usage?.completionTokens ?? null,
        cost,
        latency,
        status,
      ],
    );
  }

  async usage(team: Team, query: UsageQueryDto): Promise<unknown[]> {
    if (query.team && query.team !== team.name)
      throw new ForbiddenException("Cannot access another team's usage");
    if (
      query.from &&
      query.to &&
      Date.parse(query.from) >= Date.parse(query.to)
    ) {
      throw new BadRequestException("from must be earlier than to");
    }
    return this.dataSource.query(
      `SELECT provider, model, COUNT(*)::integer AS requests,
              COUNT(*) FILTER (WHERE status >= 400)::integer AS failures,
              COUNT(*) FILTER (WHERE prompt_tokens IS NULL)::integer AS unknown_usage,
              SUM(prompt_tokens)::bigint AS prompt_tokens,
              SUM(completion_tokens)::bigint AS completion_tokens,
              SUM(cost_usd) AS cost_usd
       FROM usage_events
       WHERE team_id = $1 AND ($2::timestamptz IS NULL OR created_at >= $2)
         AND ($3::timestamptz IS NULL OR created_at < $3)
       GROUP BY provider, model ORDER BY provider, model`,
      [team.id, query.from ?? null, query.to ?? null],
    );
  }
}
