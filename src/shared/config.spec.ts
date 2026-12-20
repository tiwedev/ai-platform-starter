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
});
