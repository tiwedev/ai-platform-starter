export interface AppConfig {
  NODE_ENV: "development" | "test" | "production";
  PORT: number;
  DB_HOST: string;
  DB_PORT: number;
  DB_USER: string;
  DB_PASSWORD: string;
  DB_NAME: string;
}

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

export function validateConfig(env: Record<string, unknown>): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  if (
    nodeEnv !== "development" &&
    nodeEnv !== "test" &&
    nodeEnv !== "production"
  ) {
    throw new Error("NODE_ENV must be development, test, or production");
  }
  return {
    NODE_ENV: nodeEnv,
    PORT: port(env, "PORT", 3000),
    DB_HOST: requiredString(env, "DB_HOST"),
    DB_PORT: port(env, "DB_PORT", 5432),
    DB_USER: requiredString(env, "DB_USER"),
    DB_PASSWORD: requiredString(env, "DB_PASSWORD"),
    DB_NAME: requiredString(env, "DB_NAME"),
  };
}
