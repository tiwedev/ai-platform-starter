import "reflect-metadata";
import "dotenv/config";
import { DataSource } from "typeorm";
import { validateConfig } from "../shared/config.js";
import { databaseOptions } from "./database-options.js";

const options = databaseOptions(validateConfig(process.env));

export default new DataSource(options);
