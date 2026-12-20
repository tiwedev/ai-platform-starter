import { Injectable } from "@nestjs/common";
import type {
  ChatInput,
  ChatResult,
  EmbeddingInput,
  EmbeddingResult,
  LlmProvider,
} from "./provider.js";

@Injectable()
export class FakeProvider implements LlmProvider {
  readonly name = "fake";

  async chat(input: ChatInput): Promise<ChatResult> {
    const content = `Fake response: ${input.messages.map((message) => message.content).join(" ")}`;
    return {
      content,
      usage: {
        promptTokens: input.messages.reduce(
          (sum, message) => sum + message.content.length,
          0,
        ),
        completionTokens: content.length,
      },
    };
  }

  async embeddings(input: EmbeddingInput): Promise<EmbeddingResult> {
    return {
      embeddings: input.input.map((text) => {
        const vector = Array<number>(8).fill(0);
        for (let index = 0; index < text.length; index++) {
          const position = index % vector.length;
          vector[position] =
            (vector[position] ?? 0) + text.charCodeAt(index) / 1000;
        }
        return vector;
      }),
      usage: {
        promptTokens: input.input.reduce((sum, text) => sum + text.length, 0),
        completionTokens: 0,
      },
    };
  }
}
