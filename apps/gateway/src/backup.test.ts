import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase } from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  backupFileName,
  msUntilNextBackup,
  runBackupNow,
  startBackupScheduler,
} from "./backup.js";
import type { Scheduler } from "./scheduler.js";
import { captureLog, fixture } from "./test-support.js";

const local = (y: number, mo: number, d: number, h: number, mi: number) =>
  new Date(y, mo - 1, d, h, mi, 0, 0);

const HOUR = 60 * 60 * 1000;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "loker-backup-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("backup naming and timing", () => {
  it("names files loker-YYYYMMDD-HHmm.db in local time", () => {
    expect(backupFileName(local(2026, 3, 7, 2, 5))).toBe(
      "loker-20260307-0205.db",
    );
  });

  it("waits until the next 02:00", () => {
    expect(msUntilNextBackup(local(2026, 12, 5, 1, 0))).toBe(HOUR);
    expect(msUntilNextBackup(local(2026, 12, 5, 2, 0))).toBe(24 * HOUR);
    expect(msUntilNextBackup(local(2026, 12, 5, 3, 0))).toBe(23 * HOUR);
  });
});

describe("runBackupNow", () => {
  it("writes a readable copy and prunes to the newest `keep`", () => {
    const { db } = fixture(new Date(), 2);
    for (const day of ["01", "02", "03"]) {
      writeFileSync(path.join(dir, `loker-202612${day}-0200.db`), "old");
    }
    writeFileSync(path.join(dir, "notes.txt"), "keep me");

    const result = runBackupNow({
      db,
      dir,
      keep: 2,
      now: () => local(2026, 12, 5, 2, 0),
    });

    expect(path.basename(result.file)).toBe("loker-20261205-0200.db");
    expect(result.removed).toEqual([
      "loker-20261202-0200.db",
      "loker-20261201-0200.db",
    ]);
    expect(readdirSync(dir).sort()).toEqual([
      "loker-20261203-0200.db",
      "loker-20261205-0200.db",
      "notes.txt",
    ]);
    const copy = openDatabase(result.file);
    const row = copy.prepare("SELECT COUNT(*) AS n FROM lockers").get() as {
      n: number;
    };
    copy.close();
    expect(row.n).toBe(2);
  });

  it("replaces a backup taken in the same minute", () => {
    const { db } = fixture(new Date(), 1);
    const options = { db, dir, keep: 5, now: () => local(2026, 12, 5, 9, 30) };
    runBackupNow(options);
    expect(() => runBackupNow(options)).not.toThrow();
    expect(readdirSync(dir)).toEqual(["loker-20261205-0930.db"]);
  });
});

describe("startBackupScheduler", () => {
  it("runs at 02:00, re-arms, logs failures and stops", () => {
    const { db } = fixture(new Date(), 1);
    const jobs: { fn: () => void; ms: number; cancelled: boolean }[] = [];
    const schedule: Scheduler = (fn, ms) => {
      const job = { fn, ms, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
    };
    const log = captureLog();
    let now = local(2026, 12, 5, 1, 0);
    let target = dir;
    const scheduler = startBackupScheduler({
      db,
      get dir() {
        return target;
      },
      keep: 3,
      now: () => now,
      log,
      schedule,
    });
    expect(jobs[0]?.ms).toBe(HOUR);

    now = local(2026, 12, 5, 2, 0);
    jobs[0]?.fn();
    expect(readdirSync(dir)).toEqual(["loker-20261205-0200.db"]);
    expect(jobs[1]?.ms).toBe(24 * HOUR);

    // A directory below a regular file cannot be created: the run fails.
    target = path.join(dir, "loker-20261205-0200.db", "nested");
    jobs[1]?.fn();
    expect(log.lines.map((l) => l.message)).toEqual([
      "backup written",
      "backup failed",
    ]);

    scheduler.stop();
    expect(jobs[2]?.cancelled).toBe(true);
  });
});
