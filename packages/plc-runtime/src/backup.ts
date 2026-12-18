import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { backupTo, type Database } from "@loker/core";
import { describeError, type Logger } from "./logger.js";
import { realScheduler, type Scheduler } from "./scheduler.js";

/** Local time of the nightly backup. */
export const BACKUP_HOUR = 2;

const BACKUP_FILE = /^loker-\d{8}-\d{4}\.db$/;

export type BackupOptions = {
  readonly db: Database;
  readonly dir: string;
  readonly keep: number;
  readonly now: () => Date;
};

export type BackupResult = {
  readonly file: string;
  readonly removed: readonly string[];
};

const pad = (n: number) => String(n).padStart(2, "0");

/** loker-YYYYMMDD-HHmm.db in local time; sorts by name = sorts by age. */
export function backupFileName(at: Date): string {
  const day = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`;
  return `loker-${day}-${pad(at.getHours())}${pad(at.getMinutes())}.db`;
}

export function runBackupNow(options: BackupOptions): BackupResult {
  mkdirSync(options.dir, { recursive: true });
  const file = path.join(options.dir, backupFileName(options.now()));
  // VACUUM INTO refuses an existing file; a rerun in the same minute replaces it.
  rmSync(file, { force: true });
  backupTo(options.db, file);
  return { file, removed: pruneBackups(options.dir, options.keep) };
}

/** Deletes all but the `keep` newest backups; returns the deleted names. */
export function pruneBackups(dir: string, keep: number): string[] {
  const old = readdirSync(dir)
    .filter((name) => BACKUP_FILE.test(name))
    .sort()
    .reverse()
    .slice(keep);
  for (const name of old) rmSync(path.join(dir, name), { force: true });
  return old;
}

/** Milliseconds from `now` until the next BACKUP_HOUR:00 local time. */
export function msUntilNextBackup(now: Date): number {
  const next = new Date(now);
  next.setHours(BACKUP_HOUR, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

export type BackupScheduler = { stop(): void };

export function startBackupScheduler(
  options: BackupOptions & {
    readonly log: Logger;
    readonly schedule?: Scheduler;
  },
): BackupScheduler {
  const schedule = options.schedule ?? realScheduler;
  let cancel: (() => void) | null = null;
  const arm = () => {
    const wait = msUntilNextBackup(options.now());
    cancel = schedule(() => {
      try {
        const result = runBackupNow(options);
        options.log.info("backup written", { ...result });
      } catch (error) {
        options.log.error("backup failed", { error: describeError(error) });
      }
      arm();
    }, wait);
  };
  arm();
  return {
    stop() {
      cancel?.();
      cancel = null;
    },
  };
}
