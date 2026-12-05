import { openDatabase, type Database } from "./database.js";
import { recordHeartbeat } from "./gateway-status.js";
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

export function gatewayUp(db: Database, now = T0): void {
  recordHeartbeat(db, true, now);
}
