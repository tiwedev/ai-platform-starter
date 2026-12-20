import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import type { DataSource } from "typeorm";

@Controller()
export class HealthController {
  constructor(private readonly dataSource: DataSource) {}

  @Get("health")
  async health(): Promise<{ status: "ok" }> {
    try {
      await this.dataSource.query("SELECT 1");
      return { status: "ok" };
    } catch {
      throw new ServiceUnavailableException("Database unavailable");
    }
  }
}
