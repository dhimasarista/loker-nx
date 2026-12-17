import { randomUUID } from "node:crypto";
import { MAX_BOOKING_DAYS } from "@loker/contracts";
import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import {
  cancelPendingUnlocks,
  expireAssignments,
  getLocker,
} from "./lockers.js";
import { fail, iso, ok, type Result } from "./result.js";
import { findUserById } from "./users.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ActiveAssignment = {
  readonly id: string;
  readonly lockerId: string;
  readonly lockerLabel: string;
  readonly door: "open" | "closed" | "unknown";
  readonly startsAt: string;
  readonly endsAt: string;
};

export function getActiveAssignment(
  db: Database,
  userId: string,
  now: Date,
): ActiveAssignment | null {
  expireAssignments(db, now);
  const row = db
    .prepare(
      `SELECT a.id, a.locker_id, l.label, l.door, a.starts_at, a.ends_at
       FROM assignments a JOIN lockers l ON l.id = a.locker_id
       WHERE a.user_id = ? AND a.status = 'active'`,
    )
    .get(userId) as
    | {
        id: string;
        locker_id: string;
        label: string;
        door: ActiveAssignment["door"];
        starts_at: string;
        ends_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    lockerId: row.locker_id,
    lockerLabel: row.label,
    door: row.door,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  };
}

type AssignInput = {
  readonly userId: string;
  readonly lockerId: string;
  readonly days: number;
  /** Who did it: the user themself, or an admin id. */
  readonly actor: string;
};

/**
 * Inside BEGIN IMMEDIATE, so two people tapping Pakai on the same locker
 * serialise: the second sees status 'assigned' and gets a conflict. The
 * partial unique indexes back this up at the storage level.
 */
export function assignLocker(
  db: Database,
  input: AssignInput,
  now: Date,
): Result<ActiveAssignment> {
  if (
    !Number.isInteger(input.days) ||
    input.days < 1 ||
    input.days > MAX_BOOKING_DAYS
  ) {
    return fail(
      "validation_failed",
      `Lama pakai 1 sampai ${MAX_BOOKING_DAYS} hari`,
    );
  }
  const action = input.actor === input.userId ? "book" : "admin_assign";
  return transaction(db, () => {
    expireAssignments(db, now);
    if (!findUserById(db, input.userId)) {
      return fail("not_found", "Pengguna tidak ditemukan");
    }
    const locker = getLocker(db, input.lockerId);
    if (!locker) return fail("not_found", "Loker tidak ditemukan");
    if (locker.status !== "available") {
      appendAudit(
        db,
        {
          actor: input.actor,
          action,
          lockerId: input.lockerId,
          result: "denied",
          detail: `status ${locker.status}`,
        },
        now,
      );
      return fail("conflict", "Loker tidak tersedia");
    }
    if (getActiveAssignment(db, input.userId, now)) {
      return fail("conflict", "Pengguna sudah memakai satu loker");
    }
    const id = randomUUID();
    const startsAt = iso(now);
    const endsAt = iso(new Date(now.getTime() + input.days * DAY_MS));
    db.prepare(
      `INSERT INTO assignments (id, locker_id, user_id, starts_at, ends_at, status)
       VALUES (?, ?, ?, ?, ?, 'active')`,
    ).run(id, input.lockerId, input.userId, startsAt, endsAt);
    db.prepare("UPDATE lockers SET status = 'assigned' WHERE id = ?").run(
      input.lockerId,
    );
    appendAudit(
      db,
      {
        actor: input.actor,
        action,
        lockerId: input.lockerId,
        result: "ok",
        detail: `${input.days} hari`,
      },
      now,
    );
    return ok({
      id,
      lockerId: locker.id,
      lockerLabel: locker.label,
      door: locker.door,
      startsAt,
      endsAt,
    });
  });
}

/**
 * Pushes the end of the user's own active assignment back by `days`. The time
 * left from `now` may never exceed MAX_BOOKING_DAYS, so a rental cannot be
 * stretched indefinitely. An assignment that already expired is gone and
 * cannot be extended.
 */
export function extendOwnAssignment(
  db: Database,
  userId: string,
  days: number,
  now: Date,
): Result<ActiveAssignment> {
  if (!Number.isInteger(days) || days < 1 || days > MAX_BOOKING_DAYS) {
    return fail(
      "validation_failed",
      `Perpanjangan 1 sampai ${MAX_BOOKING_DAYS} hari`,
    );
  }
  return transaction(db, () => {
    const active = getActiveAssignment(db, userId, now);
    if (!active) return fail("not_found", "Kamu belum memakai loker");
    const newEnd = Date.parse(active.endsAt) + days * DAY_MS;
    if (newEnd - now.getTime() > MAX_BOOKING_DAYS * DAY_MS) {
      appendAudit(
        db,
        {
          actor: userId,
          action: "extend",
          lockerId: active.lockerId,
          result: "denied",
          detail: `+${days} hari melewati batas`,
        },
        now,
      );
      return fail(
        "validation_failed",
        `Sisa waktu pakai tidak boleh lebih dari ${MAX_BOOKING_DAYS} hari`,
      );
    }
    const endsAt = iso(new Date(newEnd));
    // Any extension puts the end more than a day away, so remind again later.
    db.prepare(
      "UPDATE assignments SET ends_at = ?, reminded_at = NULL WHERE id = ?",
    ).run(endsAt, active.id);
    appendAudit(
      db,
      {
        actor: userId,
        action: "extend",
        lockerId: active.lockerId,
        result: "ok",
        detail: `+${days} hari`,
      },
      now,
    );
    return ok({ ...active, endsAt });
  });
}

/** Ends the user's own active assignment. */
export function releaseOwnLocker(
  db: Database,
  userId: string,
  now: Date,
): Result<{ lockerId: string }> {
  return transaction(db, () => {
    const active = getActiveAssignment(db, userId, now);
    if (!active) return fail("not_found", "Kamu belum memakai loker");
    return endAssignment(
      db,
      active.id,
      active.lockerId,
      userId,
      "release",
      now,
    );
  });
}

/** Admin override: frees a locker whoever holds it. */
export function releaseLockerByAdmin(
  db: Database,
  lockerId: string,
  adminId: string,
  now: Date,
): Result<{ lockerId: string }> {
  return transaction(db, () => {
    expireAssignments(db, now);
    const row = db
      .prepare(
        "SELECT id FROM assignments WHERE locker_id = ? AND status = 'active'",
      )
      .get(lockerId) as { id: string } | undefined;
    if (!row) return fail("not_found", "Loker tidak sedang dipakai");
    return endAssignment(db, row.id, lockerId, adminId, "admin_release", now);
  });
}

function endAssignment(
  db: Database,
  assignmentId: string,
  lockerId: string,
  actor: string,
  action: string,
  now: Date,
): Result<{ lockerId: string }> {
  db.prepare(
    "UPDATE assignments SET status = 'released', ends_at = ? WHERE id = ?",
  ).run(iso(now), assignmentId);
  db.prepare(
    "UPDATE lockers SET status = 'available' WHERE id = ? AND status = 'assigned'",
  ).run(lockerId);
  cancelPendingUnlocks(db, lockerId, now);
  appendAudit(db, { actor, action, lockerId, result: "ok" }, now);
  return ok({ lockerId });
}
