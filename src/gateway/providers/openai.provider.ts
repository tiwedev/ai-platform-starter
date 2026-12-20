import { ConfigService } from "@nestjs/config";
import { Injectable } from "@nestjs/common";
import type { AppConfig } from "../../shared/config.js";
import { postJson, record, vectors } from "./http.js";
import { ProviderError, validTokens } from "./provider.js";
import type {
  ChatInput,
  ChatResult,
  EmbeddingInput,
  EmbeddingResult,
  LlmProvider,
} from "./provider.js";

@Injectable()
export class OpenAiProvider implements LlmProvider {
  readonly name = "openai";
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  private async request(
    path: string,
    body: object,
  ): Promise<Record<string, unknown>> {
    return record(
      await postJson(
        `${this.config.get("OPENAI_BASE_URL", { infer: true })}${path}`,
        body,
        this.config.get("PROVIDER_TIMEOUT_MS", { infer: true }),
        {
          authorization: `Bearer ${this.config.get("OPENAI_API_KEY", { infer: true })}`,
        },
      ),
    );
  }

  async chat(input: ChatInput): Promise<ChatResult> {
    const data = await this.request("/chat/completions", {
      ...input,
      stream: false,
    });
    const choices = data.choices;
    const first = Array.isArray(choices) ? record(choices[0]) : {};
    const message = record(first.message);
    const usage = record(data.usage);
    if (
      typeof message.content !== "string" ||
      !validTokens(usage.prompt_tokens) ||
      !validTokens(usage.completion_tokens)
    ) {
      throw new ProviderError(
        502,
        "OpenAI returned an invalid chat response",
        true,
      );
    }
    return {
      content: message.content,
      usage: {
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
      },
    };
  }

  async embeddings(input: EmbeddingInput): Promise<EmbeddingResult> {
    const data = await this.request("/embeddings", input);
    const usage = record(data.usage);
    if (!validTokens(usage.prompt_tokens) || !Array.isArray(data.data)) {
      throw new ProviderError(
        502,
        "OpenAI returned an invalid embedding response",
        true,
      );
    }
    const entries = data.data.map(record);
    if (entries.some((entry, index) => entry.index !== index)) {
      throw new ProviderError(
        502,
        "OpenAI returned invalid embedding indices",
        true,
      );
    }
    return {
      embeddings: vectors(
        entries.map((entry) => entry.embedding),
        input.input.length,
      ),
      usage: { promptTokens: usage.prompt_tokens, completionTokens: 0 },
    };
  }
}
