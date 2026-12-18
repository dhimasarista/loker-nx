// One backup now, then prune: `pnpm --filter @loker/plc-runtime backup`.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { openDatabase } from "@loker/core";
import { runBackupNow } from "./backup.js";
import { loadPlcConfig } from "./config.js";
import { createLogger, describeError } from "./logger.js";

const log = createLogger();
try {
  const config = loadPlcConfig();
  mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = openDatabase(config.dbPath);
  try {
    const result = runBackupNow({
      db,
      dir: config.backupDir,
      keep: config.backupKeep,
      now: () => new Date(),
    });
    log.info("backup written", { ...result });
  } finally {
    db.close();
  }
} catch (error) {
  log.error("backup failed", { error: describeError(error) });
  process.exitCode = 1;
}
