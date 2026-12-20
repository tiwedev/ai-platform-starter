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
export class OllamaProvider implements LlmProvider {
  readonly name = "ollama";
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  private async request(
    path: string,
    body: object,
  ): Promise<Record<string, unknown>> {
    return record(
      await postJson(
        `${this.config.get("OLLAMA_BASE_URL", { infer: true })}${path}`,
        body,
        this.config.get("PROVIDER_TIMEOUT_MS", { infer: true }),
      ),
    );
  }

  async chat(input: ChatInput): Promise<ChatResult> {
    const data = await this.request("/api/chat", {
      model: input.model,
      messages: input.messages,
      stream: false,
      ...(input.temperature === undefined
        ? {}
        : { options: { temperature: input.temperature } }),
    });
    const message = record(data.message);
    if (
      typeof message.content !== "string" ||
      !validTokens(data.prompt_eval_count) ||
      !validTokens(data.eval_count)
    ) {
      throw new ProviderError(
        502,
        "Ollama returned an invalid chat response",
        true,
      );
    }
    return {
      content: message.content,
      usage: {
        promptTokens: data.prompt_eval_count,
        completionTokens: data.eval_count,
      },
    };
  }

  async embeddings(input: EmbeddingInput): Promise<EmbeddingResult> {
    const data = await this.request("/api/embed", input);
    if (!validTokens(data.prompt_eval_count)) {
      throw new ProviderError(502, "Ollama returned invalid token usage", true);
    }
    return {
      embeddings: vectors(data.embeddings, input.input.length),
      usage: { promptTokens: data.prompt_eval_count, completionTokens: 0 },
    };
  }
}
