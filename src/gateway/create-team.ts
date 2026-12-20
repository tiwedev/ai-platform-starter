import { randomBytes } from "node:crypto";
import dataSource from "../database/data-source.js";
import { hashApiKey } from "./auth.guard.js";

async function main(): Promise<void> {
  const name = process.argv[2];
  if (
    !name ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name) ||
    process.argv.length !== 3
  ) {
    throw new Error(
      "Usage: npm run team:create -- <team-name> (letters, digits, _ and -)",
    );
  }
  const key = `ak_${randomBytes(32).toString("base64url")}`;
  await dataSource.initialize();
  try {
    await dataSource.query(
      "INSERT INTO teams (name, api_key_hash) VALUES ($1, $2)",
      [name, hashApiKey(key)],
    );
  } finally {
    await dataSource.destroy();
  }
  console.log(
    `Created team ${name}. Store this key securely; it will not be shown again:\n${key}`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
