import { randomUUID } from "node:crypto";
import type { CommandStatus } from "@loker/contracts";
import { getActiveAssignment } from "./assignments.js";
import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { getGatewayStatus } from "./gateway-status.js";
import { getLocker } from "./lockers.js";
import { fail, iso, ok, type Result } from "./result.js";
import type { User } from "./users.js";

/** A command not picked up within this window is never executed. */
export const COMMAND_TTL_MS = 15_000;

export type StoredCommand = {
  readonly id: string;
  readonly lockerId: string;
  readonly requestedBy: string;
  readonly status: CommandStatus;
  readonly error: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
};

type CommandRow = {
  id: string;
  locker_id: string;
  requested_by: string;
  status: CommandStatus;
  error: string | null;
  created_at: string;
  expires_at: string;
};

function toCommand(r: CommandRow): StoredCommand {
  return {
    id: r.id,
    lockerId: r.locker_id,
    requestedBy: r.requested_by,
    status: r.status,
    error: r.error,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

/**
 * The only way a door opens. Checks ownership (admins may open any enabled
 * locker), refuses when the gateway is down, de-duplicates double taps, and
 * writes command + audit in one transaction. Presence (QR scan) and rate
 * limiting are checked by the caller before this.
 */
export function requestUnlock(
  db: Database,
  user: Pick<User, "id" | "role">,
  lockerId: string,
  now: Date,
): Result<{ commandId: string; status: CommandStatus }> {
  return transaction(db, () => {
    const deny = (
      code: "forbidden" | "not_found" | "device_offline",
      message: string,
    ) => {
      appendAudit(
        db,
        {
          actor: user.id,
          action: "unlock_request",
          lockerId,
          result: "denied",
          detail: code,
        },
        now,
      );
      return fail(code, message);
    };
    const locker = getLocker(db, lockerId);
    if (!locker) return deny("not_found", "Loker tidak ditemukan");
    if (locker.status === "disabled")
      return deny("forbidden", "Loker nonaktif");
    if (user.role !== "admin") {
      const active = getActiveAssignment(db, user.id, now);
      if (active?.lockerId !== lockerId) {
        return deny("forbidden", "Loker ini bukan milikmu");
      }
    }
    if (!getGatewayStatus(db, now).online) {
      return deny("device_offline", "Perangkat loker sedang offline");
    }
    const inFlight = db
      .prepare(
        `SELECT id, status FROM commands
         WHERE locker_id = ? AND status IN ('pending', 'sent') AND expires_at > ?`,
      )
      .get(lockerId, iso(now)) as
      { id: string; status: CommandStatus } | undefined;
    if (inFlight)
      return ok({ commandId: inFlight.id, status: inFlight.status });

    const id = randomUUID();
    db.prepare(
      `INSERT INTO commands
         (id, type, locker_id, requested_by, status, error, created_at, expires_at, updated_at)
       VALUES (?, 'unlock', ?, ?, 'pending', NULL, ?, ?, ?)`,
    ).run(
      id,
      lockerId,
      user.id,
      iso(now),
      iso(new Date(now.getTime() + COMMAND_TTL_MS)),
      iso(now),
    );
    appendAudit(
      db,
      {
        actor: user.id,
        action: "unlock_request",
        lockerId,
        result: "ok",
        detail: id,
      },
      now,
    );
    return ok({ commandId: id, status: "pending" as const });
  });
}

export function getCommand(db: Database, id: string): StoredCommand | null {
  const row = db.prepare("SELECT * FROM commands WHERE id = ?").get(id) as
    CommandRow | undefined;
  return row ? toCommand(row) : null;
}

/**
 * Gateway side. Expires stale pending commands, then returns the rest oldest
 * first. Expired ones are never executed late.
 */
export function takePendingCommands(
  db: Database,
  now: Date,
  limit = 10,
): StoredCommand[] {
  return transaction(db, () => {
    const stale = db
      .prepare(
        "SELECT id, locker_id FROM commands WHERE status = 'pending' AND expires_at <= ?",
      )
      .all(iso(now)) as { id: string; locker_id: string }[];
    for (const c of stale) {
      db.prepare(
        "UPDATE commands SET status = 'expired', updated_at = ? WHERE id = ?",
      ).run(iso(now), c.id);
      appendAudit(
        db,
        {
          actor: "gateway",
          action: "unlock_expired",
          lockerId: c.locker_id,
          result: "failed",
          detail: c.id,
        },
        now,
      );
    }
    const rows = db
      .prepare(
        "SELECT * FROM commands WHERE status = 'pending' ORDER BY created_at LIMIT ?",
      )
      .all(limit) as CommandRow[];
    return rows.map(toCommand);
  });
}

/** pending -> sent. False when someone else already moved it (idempotency). */
export function markCommandSent(db: Database, id: string, now: Date): boolean {
  const result = db
    .prepare(
      `UPDATE commands SET status = 'sent', updated_at = ?
       WHERE id = ? AND status = 'pending' AND expires_at > ?`,
    )
    .run(iso(now), id, iso(now));
  return result.changes === 1;
}

export type CommandOutcome =
  { readonly ok: true } | { readonly ok: false; readonly error: string };

/** sent -> done | failed, with an audit row. */
export function finishCommand(
  db: Database,
  id: string,
  outcome: CommandOutcome,
  now: Date,
): boolean {
  return transaction(db, () => {
    const command = getCommand(db, id);
    if (command?.status !== "sent") return false;
    const status = outcome.ok ? "done" : "failed";
    const error = outcome.ok ? null : outcome.error.slice(0, 500);
    db.prepare(
      "UPDATE commands SET status = ?, error = ?, updated_at = ? WHERE id = ?",
    ).run(status, error, iso(now), id);
    appendAudit(
      db,
      {
        actor: "gateway",
        action: outcome.ok ? "unlock_done" : "unlock_failed",
        lockerId: command.lockerId,
        result: outcome.ok ? "ok" : "failed",
        detail: error ?? id,
      },
      now,
    );
    return true;
  });
}

/**
 * On gateway start: a command left in 'sent' means the gateway died mid-write.
 * Its outcome is unknown, so it is closed as failed; the door state read that
 * follows shows what really happened.
 */
export function failInterruptedCommands(db: Database, now: Date): number {
  const rows = db
    .prepare("SELECT id FROM commands WHERE status = 'sent'")
    .all() as { id: string }[];
  for (const r of rows) {
    finishCommand(
      db,
      r.id,
      { ok: false, error: "gateway restarted mid-command" },
      now,
    );
  }
  return rows.length;
}
