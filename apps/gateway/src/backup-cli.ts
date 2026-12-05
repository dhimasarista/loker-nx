import { runBackupNow } from "./backup.js";
import { describeError } from "./logger.js";
import { openRuntime } from "./runtime.js";

const { config, db, log } = openRuntime();
try {
  const result = runBackupNow({
    db,
    dir: config.backupDir,
    keep: config.backupKeep,
    now: () => new Date(),
  });
  log.info("backup written", { ...result });
} catch (error) {
  log.error("backup failed", { error: describeError(error) });
  process.exitCode = 1;
} finally {
  db.close();
}
