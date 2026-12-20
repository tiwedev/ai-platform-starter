import type { ProviderName } from "../../shared/config.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatInput {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
}

export interface EmbeddingInput {
  model: string;
  input: string[];
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResult {
  content: string;
  usage: Usage;
}

export interface EmbeddingResult {
  embeddings: number[][];
  usage: Usage;
}

export interface LlmProvider {
  readonly name: ProviderName;
  chat(input: ChatInput): Promise<ChatResult>;
  embeddings(input: EmbeddingInput): Promise<EmbeddingResult>;
}

export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export function validTokens(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 2147483647
  );
}
