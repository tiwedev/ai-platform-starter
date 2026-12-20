import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Matches,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type { ChatMessage } from "./providers/provider.js";

export class MessageDto implements ChatMessage {
  @ApiProperty({ enum: ["system", "user", "assistant"] })
  @IsIn(["system", "user", "assistant"])
  role!: "system" | "user" | "assistant";

  @ApiProperty({ maxLength: 100000 })
  @IsString()
  @MinLength(1)
  @MaxLength(100000)
  content!: string;
}

export class ChatDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/)
  model!: string;

  @ApiProperty({ type: [MessageDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => MessageDto)
  messages!: MessageDto[];

  @ApiPropertyOptional({ minimum: 0, maximum: 2 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(2)
  temperature?: number;
}

export class EmbeddingsDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/)
  model!: string;

  @ApiProperty({ type: [String], description: "Nonempty input strings" })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(100000, { each: true })
  input!: string[];
}

export class UsageQueryDto {
  @ApiPropertyOptional({ description: "Own team name" })
  @IsOptional()
  @IsString()
  @MinLength(1)
  team?: string;

  @ApiPropertyOptional({ description: "Inclusive ISO 8601 timestamp" })
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @ApiPropertyOptional({ description: "Exclusive ISO 8601 timestamp" })
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;
}
