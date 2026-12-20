import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { OllamaProvider } from "./ollama.provider.js";
import { OpenAiProvider } from "./openai.provider.js";
import { ProviderError } from "./provider.js";

describe("HTTP providers", () => {
  const fetchMock = jest.spyOn(globalThis, "fetch");
  let openai: OpenAiProvider;
  let ollama: OllamaProvider;

  beforeEach(async () => {
    fetchMock.mockReset();
    const config: Record<string, string | number> = {
      OPENAI_BASE_URL: "https://example.test/v1",
      OPENAI_API_KEY: "test-key",
      OLLAMA_BASE_URL: "http://localhost:11434",
      PROVIDER_TIMEOUT_MS: 1000,
    };
    const module = await Test.createTestingModule({
      providers: [
        OpenAiProvider,
        OllamaProvider,
        {
          provide: ConfigService,
          useValue: { get: (name: string) => config[name] },
        },
      ],
    }).compile();
    openai = module.get(OpenAiProvider);
    ollama = module.get(OllamaProvider);
  });

  afterEach(() => {
    fetchMock.mockReset();
  });

  it("maps OpenAI chat and embeddings to the common result", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: "answer" } }],
        usage: { prompt_tokens: 4, completion_tokens: 3 },
      }),
    );
    await expect(
      openai.chat({
        model: "model",
        messages: [{ role: "user", content: "hello" }],
      }),
    ).resolves.toEqual({
      content: "answer",
      usage: { promptTokens: 4, completionTokens: 3 },
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://example.test/v1/chat/completions",
    );
    fetchMock.mockResolvedValueOnce(
      Response.json({
        data: [{ index: 0, embedding: [0.1, 0.2] }],
        usage: { prompt_tokens: 4 },
      }),
    );
    await expect(
      openai.embeddings({ model: "model", input: ["hello"] }),
    ).resolves.toEqual({
      embeddings: [[0.1, 0.2]],
      usage: { promptTokens: 4, completionTokens: 0 },
    });
  });

  it("maps Ollama chat, temperature and embeddings to the common result", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        message: { content: "answer" },
        prompt_eval_count: 5,
        eval_count: 2,
      }),
    );
    await expect(
      ollama.chat({
        model: "model",
        messages: [{ role: "user", content: "hello" }],
        temperature: 0.2,
      }),
    ).resolves.toEqual({
      content: "answer",
      usage: { promptTokens: 5, completionTokens: 2 },
    });
    const options = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(String(options?.body))).toMatchObject({
      stream: false,
      options: { temperature: 0.2 },
    });
    fetchMock.mockResolvedValueOnce(
      Response.json({ embeddings: [[0.3]], prompt_eval_count: 6 }),
    );
    await expect(
      ollama.embeddings({ model: "model", input: ["hello"] }),
    ).resolves.toEqual({
      embeddings: [[0.3]],
      usage: { promptTokens: 6, completionTokens: 0 },
    });
  });

  it("marks 4xx nonretryable and 5xx and network errors retryable", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 400 }));
    await expect(
      openai.chat({ model: "model", messages: [] }),
    ).rejects.toMatchObject({ status: 400, retryable: false });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(
      openai.chat({ model: "model", messages: [] }),
    ).rejects.toMatchObject({ status: 503, retryable: true });
    fetchMock.mockRejectedValueOnce(new Error("network"));
    await expect(
      openai.chat({ model: "model", messages: [] }),
    ).rejects.toMatchObject({ status: 503, retryable: true });
  });

  it("rejects malformed or incomplete provider responses", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ embeddings: [[1]], prompt_eval_count: null }),
    );
    await expect(
      ollama.embeddings({ model: "model", input: ["hello"] }),
    ).rejects.toBeInstanceOf(ProviderError);
  });
});
