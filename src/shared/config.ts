export interface AppConfig {
  NODE_ENV: "development" | "test" | "production";
  PORT: number;
  DB_HOST: string;
  DB_PORT: number;
  DB_USER: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  PROVIDER_ORDER: ProviderName[];
  PROVIDER_PRICES: ProviderPrices;
  OPENAI_API_KEY: string;
  OPENAI_BASE_URL: string;
  OLLAMA_BASE_URL: string;
  PROVIDER_TIMEOUT_MS: number;
  RATE_LIMIT: number;
  RATE_LIMIT_TTL_MS: number;
}

export type ProviderName = "openai" | "ollama" | "fake";
export type ProviderPrices = Partial<
  Record<ProviderName, Record<string, { input: number; output: number }>>
>;

function requiredString(env: Record<string, unknown>, key: string): string {
  const value = env[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${key} must be a non-empty string`);
  }
  return value;
}

function port(
  env: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = env[key] ?? String(fallback);
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new Error(`${key} must be an integer between 1 and 65535`);
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`${key} must be an integer between 1 and 65535`);
  }
  return parsed;
}

function positiveInteger(
  env: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = env[key] ?? String(fallback);
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  ) {
    throw new Error(`${key} must be a positive integer`);
  }
  return Number(value);
}

function url(
  env: Record<string, unknown>,
  key: string,
  fallback: string,
): string {
  const value = env[key] ?? fallback;
  if (typeof value !== "string") throw new Error(`${key} must be a URL`);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${key} must be a URL`);
  }
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(`${key} must be an HTTP(S) URL without credentials`);
  }
  return value.replace(/\/+$/, "");
}

function prices(env: Record<string, unknown>): ProviderPrices {
  const raw =
    env.PROVIDER_PRICES ??
    '{"ollama":{"llama3.2":{"input":0,"output":0},"nomic-embed-text":{"input":0,"output":0}},"fake":{"fake-model":{"input":1,"output":2}}}';
  if (typeof raw !== "string") throw new Error("PROVIDER_PRICES must be JSON");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("PROVIDER_PRICES must be JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("PROVIDER_PRICES must be an object");
  }
  for (const [provider, models] of Object.entries(parsed)) {
    if (
      !["openai", "ollama", "fake"].includes(provider) ||
      !models ||
      typeof models !== "object" ||
      Array.isArray(models)
    ) {
      throw new Error("PROVIDER_PRICES contains an invalid provider");
    }
    for (const [model, price] of Object.entries(models)) {
      if (
        !model ||
        !price ||
        typeof price !== "object" ||
        Array.isArray(price)
      ) {
        throw new Error("PROVIDER_PRICES contains an invalid model");
      }
      const { input, output } = price as Record<string, unknown>;
      if (
        typeof input !== "number" ||
        !Number.isFinite(input) ||
        input < 0 ||
        input > 1_000_000 ||
        typeof output !== "number" ||
        !Number.isFinite(output) ||
        output < 0 ||
        output > 1_000_000
      ) {
        throw new Error(
          "PROVIDER_PRICES requires input and output prices between 0 and 1000000",
        );
      }
    }
  }
  return parsed as ProviderPrices;
}

export function validateConfig(env: Record<string, unknown>): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  if (
    nodeEnv !== "development" &&
    nodeEnv !== "test" &&
    nodeEnv !== "production"
  ) {
    throw new Error("NODE_ENV must be development, test, or production");
  }
  const order = env.PROVIDER_ORDER ?? "ollama";
  if (typeof order !== "string")
    throw new Error("PROVIDER_ORDER must be a comma-separated list");
  const providers = order.split(",").map((item) => item.trim());
  if (
    providers.some((item) => !["openai", "ollama", "fake"].includes(item)) ||
    new Set(providers).size !== providers.length
  ) {
    throw new Error("PROVIDER_ORDER must contain unique supported providers");
  }
  const apiKey = env.OPENAI_API_KEY ?? "";
  if (typeof apiKey !== "string")
    throw new Error("OPENAI_API_KEY must be a string");
  if (providers.includes("openai") && !apiKey.trim()) {
    throw new Error("OPENAI_API_KEY is required when openai is enabled");
  }
  return {
    NODE_ENV: nodeEnv,
    PORT: port(env, "PORT", 3000),
    DB_HOST: requiredString(env, "DB_HOST"),
    DB_PORT: port(env, "DB_PORT", 5432),
    DB_USER: requiredString(env, "DB_USER"),
    DB_PASSWORD: requiredString(env, "DB_PASSWORD"),
    DB_NAME: requiredString(env, "DB_NAME"),
    PROVIDER_ORDER: providers as ProviderName[],
    PROVIDER_PRICES: prices(env),
    OPENAI_API_KEY: apiKey,
    OPENAI_BASE_URL: url(env, "OPENAI_BASE_URL", "https://api.openai.com/v1"),
    OLLAMA_BASE_URL: url(env, "OLLAMA_BASE_URL", "http://localhost:11434"),
    PROVIDER_TIMEOUT_MS: positiveInteger(env, "PROVIDER_TIMEOUT_MS", 30000),
    RATE_LIMIT: positiveInteger(env, "RATE_LIMIT", 60),
    RATE_LIMIT_TTL_MS: positiveInteger(env, "RATE_LIMIT_TTL_MS", 60000),
  };
}
