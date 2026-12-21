import { randomUUID } from "node:crypto";
import type { CommandIntent, CommandStatus } from "@loker/contracts";
import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { getPlcStatus } from "./plc-status.js";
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
  /** Why the door opens; the PLC command bit follows it. Old rows: "open". */
  readonly intent: CommandIntent;
  readonly error: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
};

type CommandRow = {
  id: string;
  locker_id: string;
  requested_by: string;
  status: CommandStatus;
  intent: CommandIntent | null;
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
    intent: r.intent ?? "open",
    error: r.error,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

export type QueuedUnlock = {
  readonly commandId: string;
  readonly status: CommandStatus;
  /** False when an unlock for the locker was already in flight. */
  readonly created: boolean;
};

/**
 * Queues an unlock for the PLC loop, or returns the one already in flight
 * for that locker (a double tap or a second scan opens the door once). The
 * caller checks who may open it and writes the audit row. `intent` is why
 * the door opens (store, take or open) and travels to the driver.
 */
export function enqueueUnlock(
  db: Database,
  lockerId: string,
  requestedBy: string,
  now: Date,
  intent: CommandIntent = "open",
): QueuedUnlock {
  const inFlight = db
    .prepare(
      `SELECT id, status FROM commands
       WHERE locker_id = ? AND status IN ('pending', 'sent') AND expires_at > ?`,
    )
    .get(lockerId, iso(now)) as
    { id: string; status: CommandStatus } | undefined;
  if (inFlight) {
    return { commandId: inFlight.id, status: inFlight.status, created: false };
  }
  const id = randomUUID();
  db.prepare(
    `INSERT INTO commands
       (id, type, locker_id, requested_by, status, intent, error, created_at, expires_at, updated_at)
     VALUES (?, 'unlock', ?, ?, 'pending', ?, NULL, ?, ?, ?)`,
  ).run(
    id,
    lockerId,
    requestedBy,
    intent,
    iso(now),
    iso(new Date(now.getTime() + COMMAND_TTL_MS)),
    iso(now),
  );
  return { commandId: id, status: "pending", created: true };
}

/**
 * Admin opens any enabled locker from the Kelola table, e.g. to help someone
 * whose door did not open. Users never call this: their doors open through
 * the station scan. Refuses while the PLC loop is not running, and writes
 * command + audit in one transaction. Rate limiting is the caller's.
 */
export function requestAdminUnlock(
  db: Database,
  actor: Pick<User, "id" | "role">,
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
          actor: actor.id,
          action: "unlock_request",
          lockerId,
          result: "denied",
          detail: code,
        },
        now,
      );
      return fail(code, message);
    };
    if (actor.role !== "admin") {
      return deny("forbidden", "Hanya admin yang boleh membuka loker dari web");
    }
    const locker = getLocker(db, lockerId);
    if (!locker) return deny("not_found", "Loker tidak ditemukan");
    if (locker.status === "disabled") {
      return deny("forbidden", "Loker nonaktif");
    }
    if (!getPlcStatus(db, now).loopRunning) {
      return deny("device_offline", "Perangkat loker sedang offline");
    }
    const queued = enqueueUnlock(db, lockerId, actor.id, now, "open");
    if (queued.created) {
      appendAudit(
        db,
        {
          actor: actor.id,
          action: "unlock_request",
          lockerId,
          result: "ok",
          detail: queued.commandId,
        },
        now,
      );
    }
    return ok({ commandId: queued.commandId, status: queued.status });
  });
}

export function getCommand(db: Database, id: string): StoredCommand | null {
  const row = db.prepare("SELECT * FROM commands WHERE id = ?").get(id) as
    CommandRow | undefined;
  return row ? toCommand(row) : null;
}

/**
 * PLC loop side. Expires stale pending commands, then returns the rest oldest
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
          actor: "plc",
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
        actor: "plc",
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
 * On PLC runtime start: a command left in 'sent' means the process died
 * mid-write.
 * Its outcome is unknown, so it is closed as failed; the door state read that
 * follows shows what really happened.
 */
export function failInterruptedCommands(db: Database, now: Date): number {
  const rows = db
    .prepare("SELECT id FROM commands WHERE status = 'sent'")
    .all() as { id: string }[];
  for (const r of rows) {
    finishCommand(db, r.id, { ok: false, error: "restarted mid-command" }, now);
  }
  return rows.length;
}
