import type { CommandIntent } from "@loker/contracts";
import {
  createUser,
  getCommand,
  listEventsAfter,
  openDatabase,
  recordHeartbeat,
  releasePlcRuntime,
  enqueueUnlock,
  requestAdminUnlock,
  seedLockers,
  type Database,
  type StoredCommand,
} from "@loker/core";
import type { Logger } from "./logger.js";

export const T0 = new Date("2026-12-05T10:00:00.000Z");

/** A clock the test moves by hand. */
export function fakeClock(start = T0) {
  let ms = start.getTime();
  return {
    now: () => new Date(ms),
    advance: (by: number) => {
      ms += by;
    },
  };
}

export type CapturedLog = Logger & {
  readonly lines: { level: string; message: string }[];
};

export function captureLog(): CapturedLog {
  const lines: { level: string; message: string }[] = [];
  const push = (level: string) => (message: string) => {
    lines.push({ level, message });
  };
  return {
    lines,
    info: push("info"),
    warn: push("warn"),
    error: push("error"),
  };
}

export type Fixture = {
  readonly db: Database;
  readonly userId: string;
  readonly barcode: string;
  readonly adminId: string;
};

/**
 * In-memory db with `lockers` lockers, one user whose items are stored in
 * A01 (phase 'stored', as after the first scan and the door closing), and
 * an admin who opens lockers.
 */
export function fixture(now: Date, lockers = 3): Fixture {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, now);
  const user = createUser(
    db,
    {
      email: "budi@example.com",
      name: "Budi",
      passwordHash: "x",
      role: "user",
    },
    now,
  );
  if (!user.ok) throw new Error(user.message);
  const admin = createUser(
    db,
    {
      email: "admin@example.com",
      name: "Admin",
      passwordHash: "x",
      role: "admin",
    },
    now,
  );
  if (!admin.ok) throw new Error(admin.message);
  db.prepare(
    `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, phase)
     VALUES ('fixture', 'A01', ?, ?, 'active', 'stored')`,
  ).run(user.value.id, now.toISOString());
  db.prepare("UPDATE lockers SET status = 'assigned' WHERE id = 'A01'").run();
  return {
    db,
    userId: user.value.id,
    barcode: user.value.barcode,
    adminId: admin.value.id,
  };
}

/**
 * Writes a fresh heartbeat (core refuses unlocks otherwise) and frees the
 * loop slot for the loop under test, then requests.
 */
export function requestA01(
  f: Fixture,
  now: Date,
  intent?: CommandIntent,
): string {
  recordHeartbeat(f.db, true, now, "test");
  releasePlcRuntime(f.db, "test");
  if (intent)
    return enqueueUnlock(f.db, "A01", f.adminId, now, intent).commandId;
  const result = requestAdminUnlock(
    f.db,
    { id: f.adminId, role: "admin" },
    "A01",
    now,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value.commandId;
}

export function command(db: Database, id: string): StoredCommand {
  const found = getCommand(db, id);
  if (!found) throw new Error(`command ${id} not found`);
  return found;
}

export function eventKinds(db: Database): string[] {
  return listEventsAfter(db, 0, 1000).map((e) => e.kind);
}
