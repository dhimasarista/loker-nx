import type { AssignmentPhase } from "@loker/contracts";
import { openDatabase, type Database } from "./database.js";
import { recordHeartbeat } from "./plc-status.js";
import { seedLockers } from "./lockers.js";
import { createUser, type Role, type User } from "./users.js";

export const T0 = new Date("2026-12-05T10:00:00.000Z");
export const at = (ms: number) => new Date(T0.getTime() + ms);
export const DAY = 24 * 60 * 60 * 1000;

export function freshDb(lockers = 3): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, T0);
  return db;
}

export function addUser(
  db: Database,
  email: string,
  role: Role = "user",
): User {
  const result = createUser(
    db,
    { email, name: email.split("@")[0]!, passwordHash: "x", role },
    T0,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

/** An account that signs in with a NIM and has no email. */
export function addNimUser(
  db: Database,
  nim: string,
  role: Role = "user",
): User {
  const result = createUser(
    db,
    { nim, name: `mhs${nim}`, passwordHash: "x", role },
    T0,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

export function plcUp(db: Database, now = T0): void {
  recordHeartbeat(db, true, now);
}

/**
 * Puts `userId` on `lockerId` in `phase` directly, without a scan (no random
 * pick, no unlock command), for tests that need a known starting state.
 */
export function holdLocker(
  db: Database,
  userId: string,
  lockerId: string,
  phase: AssignmentPhase = "stored",
  now = T0,
): string {
  const id = `as-${userId}-${lockerId}`;
  db.prepare(
    `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, phase)
     VALUES (?, ?, ?, ?, 'active', ?)`,
  ).run(id, lockerId, userId, now.toISOString(), phase);
  db.prepare("UPDATE lockers SET status = 'assigned' WHERE id = ?").run(
    lockerId,
  );
  return id;
}
