import {
  assignLocker,
  createUser,
  getCommand,
  listEventsAfter,
  openDatabase,
  recordHeartbeat,
  releasePlcRuntime,
  requestUnlock,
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
};

/** In-memory db with `lockers` lockers and one user holding A01. */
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
  const assigned = assignLocker(
    db,
    { userId: user.value.id, lockerId: "A01", days: 1, actor: user.value.id },
    now,
  );
  if (!assigned.ok) throw new Error(assigned.message);
  return { db, userId: user.value.id };
}

/**
 * Writes a fresh heartbeat (web refuses unlocks otherwise) and frees the
 * loop slot for the loop under test, then requests.
 */
export function requestA01(f: Fixture, now: Date): string {
  recordHeartbeat(f.db, true, now, "test");
  releasePlcRuntime(f.db, "test");
  const result = requestUnlock(
    f.db,
    { id: f.userId, role: "user" },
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
