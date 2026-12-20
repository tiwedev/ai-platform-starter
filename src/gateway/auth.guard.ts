import { createHash } from "node:crypto";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import type { Request } from "express";
import type { DataSource } from "typeorm";

export interface Team {
  id: string;
  name: string;
}

export type TeamRequest = Request & { team: Team };

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TeamRequest>();
    const key = request.header("x-api-key");
    if (!key || !/^ak_[A-Za-z0-9_-]{43}$/.test(key)) {
      throw new UnauthorizedException("Invalid API key");
    }
    const teams: Team[] = await this.dataSource.query(
      "SELECT id, name FROM teams WHERE api_key_hash = $1",
      [hashApiKey(key)],
    );
    const team = teams[0];
    if (!team) throw new UnauthorizedException("Invalid API key");
    request.team = team;
    return true;
  }
}
