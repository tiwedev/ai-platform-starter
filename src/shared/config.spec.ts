import { validateConfig } from "./config.js";

const env = {
  DB_HOST: "localhost",
  DB_USER: "platform",
  DB_PASSWORD: "local-only",
  DB_NAME: "platform",
};

describe("validateConfig", () => {
  it("applies defaults and parses ports", () => {
    expect(validateConfig({ ...env, PORT: "4000" })).toMatchObject({
      NODE_ENV: "development",
      PORT: 4000,
      DB_PORT: 5432,
    });
  });

  it.each(["", "0", "65536", "12x", "1.5"])(
    "rejects invalid port %s",
    (value) => {
      expect(() => validateConfig({ ...env, DB_PORT: value })).toThrow(
        "DB_PORT",
      );
    },
  );

  it("rejects missing database settings without exposing values", () => {
    expect(() => validateConfig({ ...env, DB_PASSWORD: "" })).toThrow(
      "DB_PASSWORD",
    );
  });

  it("rejects an invalid environment", () => {
    expect(() => validateConfig({ ...env, NODE_ENV: "staging" })).toThrow(
      "NODE_ENV",
    );
  });

  it("rejects invalid provider orders and missing OpenAI credentials", () => {
    expect(() =>
      validateConfig({ ...env, PROVIDER_ORDER: "fake,fake" }),
    ).toThrow("PROVIDER_ORDER");
    expect(() => validateConfig({ ...env, PROVIDER_ORDER: "openai" })).toThrow(
      "OPENAI_API_KEY",
    );
  });

  it("rejects invalid prices rather than charging zero", () => {
    expect(() =>
      validateConfig({
        ...env,
        PROVIDER_PRICES: '{"fake":{"model":{"input":-1,"output":0}}}',
      }),
    ).toThrow("PROVIDER_PRICES");
    expect(() =>
      validateConfig({ ...env, PROVIDER_PRICES: "not-json" }),
    ).toThrow("PROVIDER_PRICES");
  });

  it("rejects chunk overlap at or above the chunk size", () => {
    expect(() =>
      validateConfig({
        ...env,
        KNOWLEDGE_CHUNK_SIZE: "100",
        KNOWLEDGE_CHUNK_OVERLAP: "100",
      }),
    ).toThrow("KNOWLEDGE_CHUNK_OVERLAP");
  });
});
