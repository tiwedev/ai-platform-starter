import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { ServiceUnavailableException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
  const query = jest.fn<() => Promise<unknown>>();
  const controller = new HealthController({ query } as unknown as DataSource);

  beforeEach(() => {
    query.mockReset();
  });

  it("reports healthy when the database responds", async () => {
    query.mockImplementationOnce(async () => [{ "?column?": 1 }]);
    await expect(controller.health()).resolves.toEqual({ status: "ok" });
    expect(query).toHaveBeenCalledWith("SELECT 1");
  });

  it("reports unavailable when the database fails", async () => {
    query.mockImplementationOnce(async () => {
      throw new Error("connection failed");
    });
    await expect(controller.health()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
