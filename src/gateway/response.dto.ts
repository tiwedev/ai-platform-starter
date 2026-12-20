import { ApiProperty } from "@nestjs/swagger";

class TokenUsageDto {
  @ApiProperty()
  promptTokens!: number;

  @ApiProperty()
  completionTokens!: number;
}

class GatewayResponseDto {
  @ApiProperty({ enum: ["openai", "ollama", "fake"] })
  provider!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ type: TokenUsageDto })
  usage!: TokenUsageDto;

  @ApiProperty({
    description: "Estimated USD, rounded to eight decimal places",
  })
  costUsd!: number;
}

export class ChatResponseDto extends GatewayResponseDto {
  @ApiProperty()
  content!: string;
}

export class EmbeddingsResponseDto extends GatewayResponseDto {
  @ApiProperty({
    type: "array",
    items: { type: "array", items: { type: "number" } },
  })
  embeddings!: number[][];
}

export class UsageAggregateDto {
  @ApiProperty()
  provider!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  requests!: number;

  @ApiProperty()
  failures!: number;

  @ApiProperty()
  unknown_usage!: number;

  @ApiProperty({ type: String, nullable: true })
  prompt_tokens!: string | null;

  @ApiProperty({ type: String, nullable: true })
  completion_tokens!: string | null;

  @ApiProperty({ type: String, nullable: true })
  cost_usd!: string | null;
}
