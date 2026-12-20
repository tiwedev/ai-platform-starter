import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { ApiKeyGuard } from "./auth.guard.js";
import type { TeamRequest } from "./auth.guard.js";
import { ChatDto, EmbeddingsDto, UsageQueryDto } from "./dto.js";
import { GatewayService } from "./gateway.service.js";
import { TeamThrottlerGuard } from "./team-throttler.guard.js";
import {
  ChatResponseDto,
  EmbeddingsResponseDto,
  UsageAggregateDto,
} from "./response.dto.js";

@ApiTags("gateway")
@ApiHeader({ name: "x-api-key", required: true })
@UseGuards(ApiKeyGuard, TeamThrottlerGuard)
@Controller("v1")
export class GatewayController {
  constructor(private readonly gateway: GatewayService) {}

  @Post("chat")
  @HttpCode(200)
  @ApiOperation({ summary: "Generate a chat response" })
  @ApiOkResponse({ type: ChatResponseDto })
  chat(@Req() request: TeamRequest, @Body() input: ChatDto) {
    return this.gateway.chat(request.team, input);
  }

  @Post("embeddings")
  @HttpCode(200)
  @ApiOperation({ summary: "Generate embeddings" })
  @ApiOkResponse({ type: EmbeddingsResponseDto })
  embeddings(@Req() request: TeamRequest, @Body() input: EmbeddingsDto) {
    return this.gateway.embeddings(request.team, input);
  }

  @Get("usage")
  @ApiOperation({ summary: "Aggregate the authenticated team's usage" })
  @ApiOkResponse({ type: [UsageAggregateDto] })
  usage(@Req() request: TeamRequest, @Query() query: UsageQueryDto) {
    return this.gateway.usage(request.team, query);
  }
}
