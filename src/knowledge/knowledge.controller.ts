import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from "@nestjs/swagger";
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { ApiKeyGuard } from "../gateway/auth.guard.js";
import type { TeamRequest } from "../gateway/auth.guard.js";
import { TeamThrottlerGuard } from "../gateway/team-throttler.guard.js";
import { KnowledgeService } from "./knowledge.service.js";

class SearchDto {
  @ApiProperty({ maxLength: 10000 })
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  query!: string;

  @ApiPropertyOptional({ default: 5, minimum: 1, maximum: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  topK?: number;
}

function userGroups(request: TeamRequest): string[] {
  const header = request.header("x-user-groups");
  if (!header) return [];
  const groups = header.split(",").map((group) => group.trim());
  if (
    groups.length > 100 ||
    groups.some((group) => !/^[a-z][a-z0-9_-]{0,63}$/.test(group))
  ) {
    throw new BadRequestException(
      "x-user-groups must be a comma-separated list of valid group names",
    );
  }
  return [...new Set(groups)];
}

@ApiTags("knowledge")
@ApiHeader({ name: "x-api-key", required: true })
@ApiHeader({
  name: "x-user-groups",
  required: false,
  description: "Demo-only comma-separated user groups",
})
@UseGuards(ApiKeyGuard, TeamThrottlerGuard)
@Controller("v1/knowledge")
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Post("search")
  @HttpCode(200)
  search(@Req() request: TeamRequest, @Body() input: SearchDto) {
    return this.knowledge.search(
      request.team,
      userGroups(request),
      input.query,
      input.topK ?? 5,
    );
  }

  @Post("ask")
  @HttpCode(200)
  ask(@Req() request: TeamRequest, @Body() input: SearchDto) {
    return this.knowledge.ask(
      request.team,
      userGroups(request),
      input.query,
      input.topK ?? 5,
    );
  }
}
