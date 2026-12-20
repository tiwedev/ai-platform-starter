import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { GatewayModule } from "./gateway/gateway.module.js";
import { KnowledgeModule } from "./knowledge/knowledge.module.js";
import { databaseOptions } from "./database/database-options.js";
import { validateConfig } from "./shared/config.js";
import type { AppConfig } from "./shared/config.js";
import { HealthController } from "./shared/health.controller.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateConfig }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) =>
        databaseOptions({
          DB_HOST: config.get("DB_HOST", { infer: true }),
          DB_PORT: config.get("DB_PORT", { infer: true }),
          DB_USER: config.get("DB_USER", { infer: true }),
          DB_PASSWORD: config.get("DB_PASSWORD", { infer: true }),
          DB_NAME: config.get("DB_NAME", { infer: true }),
        }),
    }),
    GatewayModule,
    KnowledgeModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
