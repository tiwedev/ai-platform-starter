import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { getDataSourceToken } from "@nestjs/typeorm";
import { GatewayService, calculateCost } from "./gateway.service.js";
import { FakeProvider } from "./providers/fake.provider.js";
import { OllamaProvider } from "./providers/ollama.provider.js";
import { OpenAiProvider } from "./providers/openai.provider.js";
import { ProviderError } from "./providers/provider.js";
import type { ChatInput, ChatResult } from "./providers/provider.js";

describe("GatewayService", () => {
  const team = { id: "team-id", name: "team" };
  const input: ChatInput = {
    model: "model",
    messages: [{ role: "user", content: "hello" }],
  };
  const result: ChatResult = {
    content: "answer",
    usage: { promptTokens: 100, completionTokens: 50 },
  };
  const first = jest.fn<(input: ChatInput) => Promise<ChatResult>>();
  const second = jest.fn<(input: ChatInput) => Promise<ChatResult>>();
  const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
  const prices = {
    fake: { model: { input: 2, output: 4 } },
    ollama: { model: { input: 1, output: 3 } },
  };
  let service: GatewayService;

  beforeEach(async () => {
    first.mockReset();
    second.mockReset();
    query.mockReset().mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        GatewayService,
        {
          provide: ConfigService,
          useValue: {
            get: (name: string) =>
              name === "PROVIDER_ORDER" ? ["fake", "ollama"] : prices,
          },
        },
        { provide: getDataSourceToken(), useValue: { query } },
        { provide: FakeProvider, useValue: { name: "fake", chat: first } },
        { provide: OllamaProvider, useValue: { name: "ollama", chat: second } },
        { provide: OpenAiProvider, useValue: { name: "openai" } },
      ],
    }).compile();
    service = module.get(GatewayService);
  });

  it("calculates input and output token costs per million", () => {
    expect(calculateCost(result.usage, prices.fake.model)).toBeCloseTo(0.0004);
  });

  it("returns the first successful result and records usage", async () => {
    first.mockResolvedValue(result);
    await expect(service.chat(team, input)).resolves.toMatchObject({
      provider: "fake",
      content: "answer",
      costUsd: 0.0004,
    });
    expect(second).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO usage_events"),
      [team.id, "fake", "model", 100, 50, 0.0004, expect.any(Number), 200],
    );
  });

  it("falls back on a timeout or 5xx and records both attempts", async () => {
    first.mockRejectedValue(new ProviderError(503, "timeout", true));
    second.mockResolvedValue(result);
    await expect(service.chat(team, input)).resolves.toMatchObject({
      provider: "ollama",
      costUsd: 0.00025,
    });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[1]).toEqual([
      team.id,
      "fake",
      "model",
      null,
      null,
      null,
      expect.any(Number),
      503,
    ]);
  });

  it("returns unavailable when all providers fail", async () => {
    first.mockRejectedValue(new ProviderError(502, "failure", true));
    second.mockRejectedValue(new ProviderError(500, "failure", true));
    await expect(service.chat(team, input)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("does not fall back on a 4xx", async () => {
    first.mockRejectedValue(new ProviderError(400, "bad request", false));
    await expect(service.chat(team, input)).rejects.toMatchObject({
      status: 400,
    });
    expect(second).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("rejects models without configured prices before contacting a provider", async () => {
    await expect(
      service.chat(team, { ...input, model: "unknown" }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(first).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("does not treat inherited object properties as configured model prices", async () => {
    await expect(
      service.chat(team, { ...input, model: "constructor" }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(first).not.toHaveBeenCalled();
  });
});
