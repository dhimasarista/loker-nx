import type { AssignmentPhase } from "@loker/contracts";
import { appendAudit } from "./audit.js";
import { enqueueUnlock } from "./commands.js";
import { transaction, type Database } from "./database.js";
import { cancelPendingUnlocks, type DoorState } from "./lockers.js";
import { fail, iso, ok, type Result } from "./result.js";

export type ActiveAssignment = {
  readonly id: string;
  readonly lockerId: string;
  readonly lockerLabel: string;
  readonly door: DoorState;
  readonly startsAt: string;
  readonly phase: AssignmentPhase;
};

/**
 * The user's locker, if any. Nothing expires: it stays theirs until the door
 * closes after the second scan, or an admin releases it.
 */
export function getActiveAssignment(
  db: Database,
  userId: string,
): ActiveAssignment | null {
  const row = db
    .prepare(
      `SELECT a.id, a.locker_id, l.label, l.door, a.starts_at, a.phase
       FROM assignments a JOIN lockers l ON l.id = a.locker_id
       WHERE a.user_id = ? AND a.status = 'active'`,
    )
    .get(userId) as
    | {
        id: string;
        locker_id: string;
        label: string;
        door: DoorState;
        starts_at: string;
        phase: AssignmentPhase;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    lockerId: row.locker_id,
    lockerLabel: row.label,
    door: row.door,
    startsAt: row.starts_at,
    phase: row.phase,
  };
}

export type UserStatus = {
  readonly barcode: string;
  readonly assignment: {
    readonly lockerLabel: string;
    readonly phase: AssignmentPhase;
  } | null;
};

/** The user's status page: their barcode and their locker, if any. Null for an unknown user. */
export function getUserStatus(db: Database, userId: string): UserStatus | null {
  const user = db
    .prepare("SELECT barcode FROM users WHERE id = ?")
    .get(userId) as { barcode: string | null } | undefined;
  if (!user) return null;
  const active = getActiveAssignment(db, userId);
  return {
    barcode: user.barcode ?? "",
    assignment: active
      ? { lockerLabel: active.lockerLabel, phase: active.phase }
      : null,
  };
}

/**
 * Admin override: frees a locker whoever holds it, e.g. when someone left
 * without the second scan or the door never reported closed. Whatever is
 * still inside is the admin's to handle.
 */
export function releaseLockerByAdmin(
  db: Database,
  lockerId: string,
  adminId: string,
  now: Date,
): Result<{ lockerId: string }> {
  return transaction(db, () => {
    const row = db
      .prepare(
        "SELECT id FROM assignments WHERE locker_id = ? AND status = 'active'",
      )
      .get(lockerId) as { id: string } | undefined;
    if (!row) return fail("not_found", "Loker tidak sedang dipakai");
    db.prepare(
      "UPDATE assignments SET status = 'released', released_at = ? WHERE id = ?",
    ).run(iso(now), row.id);
    db.prepare(
      "UPDATE lockers SET status = 'available' WHERE id = ? AND status = 'assigned'",
    ).run(lockerId);
    cancelPendingUnlocks(db, lockerId, now);
    // The release that clears the PLC latch and lamp: the take bit.
    enqueueUnlock(db, lockerId, adminId, now, "take");
    appendAudit(
      db,
      { actor: adminId, action: "admin_release", lockerId, result: "ok" },
      now,
    );
    return ok({ lockerId });
  });
}
