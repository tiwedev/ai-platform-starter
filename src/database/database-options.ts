import type { DataSourceOptions } from "typeorm";
import type { AppConfig } from "../shared/config.js";
import { EnableVector1760000000000 } from "./migrations/1760000000000-enable-vector.js";
import { Gateway1760000001000 } from "./migrations/1760000001000-gateway.js";

type DatabaseConfig = Pick<
  AppConfig,
  "DB_HOST" | "DB_PORT" | "DB_USER" | "DB_PASSWORD" | "DB_NAME"
>;

export function databaseOptions(config: DatabaseConfig): DataSourceOptions {
  return {
    type: "postgres",
    host: config.DB_HOST,
    port: config.DB_PORT,
    username: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    migrations: [EnableVector1760000000000, Gateway1760000001000],
    migrationsRun: true,
    synchronize: false,
  };
}
