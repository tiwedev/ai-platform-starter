import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module.js";
import type { AppConfig } from "./shared/config.js";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<AppConfig, true>);
  app.enableShutdownHooks();
  await app.listen(config.get("PORT", { infer: true }), "0.0.0.0");
}

void bootstrap();
