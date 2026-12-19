import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./database.js";
import { MIGRATIONS } from "./migrations.js";
import { getPlcLinkInfo, getPlcStatus } from "./plc-status.js";
import { T0, at } from "./test-helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A database file as the previous release left it, status row included. */
function previousRelease(): string {
  const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
  dirs.push(dir);
  const file = join(dir, "loker.db");
  const db = new DatabaseSync(file);
  // Everything before the gateway_status rename, which is what the previous release shipped.
  const before = MIGRATIONS.findIndex((sql) =>
    sql.includes("RENAME TO plc_status"),
  );
  for (const sql of MIGRATIONS.slice(0, before)) db.exec(sql);
  db.exec(`PRAGMA user_version = ${before}`);
  db.prepare(
    "INSERT INTO gateway_status (id, seen_at, plc_online, info) VALUES (1, ?, 1, ?)",
  ).run(T0.toISOString(), JSON.stringify({ driver: "simulated" }));
  db.prepare(
    "INSERT INTO alert_state (key, down_since, alerted_at) VALUES ('gateway', ?, NULL)",
  ).run(T0.toISOString());
  db.close();
  return file;
}

describe("plc_status migration", () => {
  it("renames the status table and keeps its row", () => {
    const db = openDatabase(previousRelease());
    expect(getPlcStatus(db, at(1))).toEqual({
      online: true,
      loopRunning: true,
      seenAt: T0.toISOString(),
    });
    expect(getPlcLinkInfo(db)).toEqual({ driver: "simulated" });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toContain("plc_status");
    expect(tables).not.toContain("gateway_status");
    expect(db.prepare("SELECT count(*) AS n FROM alert_state").get()).toEqual(
      expect.objectContaining({ n: 0 }),
    );
    db.close();
  });

  it("runs once: reopening an upgraded file changes nothing", () => {
    const file = previousRelease();
    openDatabase(file).close();
    const db = openDatabase(file);
    const version = db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    expect(version.user_version).toBe(MIGRATIONS.length);
    expect(getPlcLinkInfo(db)).toEqual({ driver: "simulated" });
    db.close();
  });
});
