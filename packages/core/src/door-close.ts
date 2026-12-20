import type { AssignmentPhase } from "@loker/contracts";
import { appendAudit } from "./audit.js";
import type { Database } from "./database.js";
import { cancelPendingUnlocks } from "./lockers.js";
import { iso } from "./result.js";

export type DoorCloseOutcome = "stored" | "released" | null;

/**
 * A locker's door went from open to closed. Called by applyDoorStates inside
 * its transaction, so the door row, the event and this change land together.
 * After the first scan (depositing) the items are now locked in; after the
 * second scan (retrieving) the user is done and the locker is free again.
 * A closing in any other phase, or on a free locker, changes nothing.
 */
export function onDoorClosed(
  db: Database,
  lockerId: string,
  now: Date,
): DoorCloseOutcome {
  const active = db
    .prepare(
      "SELECT id, user_id, phase FROM assignments WHERE locker_id = ? AND status = 'active'",
    )
    .get(lockerId) as
    { id: string; user_id: string; phase: AssignmentPhase } | undefined;
  if (!active) return null;
  if (active.phase === "depositing") {
    db.prepare("UPDATE assignments SET phase = 'stored' WHERE id = ?").run(
      active.id,
    );
    appendAudit(
      db,
      { actor: active.user_id, action: "door_stored", lockerId, result: "ok" },
      now,
    );
    return "stored";
  }
  if (active.phase === "retrieving") {
    db.prepare(
      "UPDATE assignments SET status = 'released', released_at = ? WHERE id = ?",
    ).run(iso(now), active.id);
    db.prepare(
      "UPDATE lockers SET status = 'available' WHERE id = ? AND status = 'assigned'",
    ).run(lockerId);
    cancelPendingUnlocks(db, lockerId, now);
    appendAudit(
      db,
      {
        actor: active.user_id,
        action: "door_released",
        lockerId,
        result: "ok",
      },
      now,
    );
    return "released";
  }
  return null;
}
