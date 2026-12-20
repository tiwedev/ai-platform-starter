import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ThrottlerModule } from "@nestjs/throttler";
import type { AppConfig } from "../shared/config.js";
import { ApiKeyGuard } from "./auth.guard.js";
import { GatewayController } from "./gateway.controller.js";
import { GatewayService } from "./gateway.service.js";
import { FakeProvider } from "./providers/fake.provider.js";
import { OllamaProvider } from "./providers/ollama.provider.js";
import { OpenAiProvider } from "./providers/openai.provider.js";
import { TeamThrottlerGuard } from "./team-throttler.guard.js";

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => [
        {
          ttl: config.get("RATE_LIMIT_TTL_MS", { infer: true }),
          limit: config.get("RATE_LIMIT", { infer: true }),
        },
      ],
    }),
  ],
  controllers: [GatewayController],
  providers: [
    GatewayService,
    ApiKeyGuard,
    TeamThrottlerGuard,
    OpenAiProvider,
    OllamaProvider,
    FakeProvider,
  ],
  exports: [GatewayService, ApiKeyGuard, TeamThrottlerGuard, ThrottlerModule],
})
export class GatewayModule {}
