import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { getDataSourceToken } from "@nestjs/typeorm";
import { ApiKeyGuard, hashApiKey } from "./auth.guard.js";

describe("ApiKeyGuard", () => {
  const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
  let guard: ApiKeyGuard;
  const key = `ak_${"a".repeat(43)}`;

  function context(keyValue: string | undefined) {
    const request = { header: () => keyValue, team: undefined as unknown };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { request, ctx };
  }

  beforeEach(async () => {
    query.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        ApiKeyGuard,
        { provide: getDataSourceToken(), useValue: { query } },
      ],
    }).compile();
    guard = module.get(ApiKeyGuard);
  });

  it("maps a valid key hash to a team", async () => {
    query.mockResolvedValue([{ id: "team-id", name: "alpha" }]);
    const { ctx, request } = context(key);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("api_key_hash = $1"),
      [hashApiKey(key)],
    );
    expect(request.team).toEqual({ id: "team-id", name: "alpha" });
  });

  it("rejects malformed or unknown keys", async () => {
    await expect(guard.canActivate(context("bad").ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValue([]);
    await expect(guard.canActivate(context(key).ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
