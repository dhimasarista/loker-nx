import { mkdirSync } from "node:fs";
import path from "node:path";
import { openDatabase, type Database } from "@loker/core";
import { loadConfig, type GatewayConfig } from "./config.js";
import { createLogger, describeError, type Logger } from "./logger.js";

export type Runtime = {
  readonly config: GatewayConfig;
  readonly db: Database;
  readonly log: Logger;
};

/** Shared start-up for main and backup-cli: config, data dir, database. */
export function openRuntime(): Runtime {
  const log = createLogger();
  let config: GatewayConfig;
  try {
    config = loadConfig();
  } catch (error) {
    log.error(describeError(error));
    process.exit(1);
  }
  mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = openDatabase(config.dbPath);
  return { config, db, log };
}
