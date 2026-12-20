import { Injectable, InternalServerErrorException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { Team } from "./auth.guard.js";

@Injectable()
export class TeamThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const team = req.team as Team | undefined;
    if (!team?.id)
      throw new InternalServerErrorException("Team not authenticated");
    return team.id;
  }

  protected generateKey(
    _context: ExecutionContext,
    teamId: string,
    name: string,
  ): string {
    return `${name}:${teamId}`;
  }
}
