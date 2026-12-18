import type { LockerStatus } from "@loker/contracts";
import type { Database } from "./database.js";
import { expireAssignments, type DoorState } from "./lockers.js";
import { iso } from "./result.js";

/**
 * Read queries for the wall monitor. Everything here is safe on a public
 * screen: no names, no emails, no actor ids.
 */

export type MonitorLocker = {
  readonly id: string;
  readonly label: string;
  readonly status: LockerStatus;
  readonly door: DoorState;
  /** End of the active rental, null when the locker is not in use. */
  readonly endsAt: string | null;
};

export function listMonitorLockers(db: Database, now: Date): MonitorLocker[] {
  expireAssignments(db, now);
  const rows = db
    .prepare(
      `SELECT l.id, l.label, l.status, l.door, a.ends_at
       FROM lockers l
       LEFT JOIN assignments a ON a.locker_id = l.id AND a.status = 'active'
       ORDER BY l.id`,
    )
    .all() as {
    id: string;
    label: string;
    status: LockerStatus;
    door: DoorState;
    ends_at: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    status: r.status,
    door: r.door,
    endsAt: r.ends_at,
  }));
}

/** Accounts that can sign in (disabled ones excluded), admins included. */
export function countRegisteredUsers(db: Database): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE disabled_at IS NULL")
    .get() as { n: number };
  return row.n;
}

export type LockerActivityKind =
  "taken" | "opened" | "released" | "extended" | "expired";

const ACTIVITY_KIND: Readonly<Record<string, LockerActivityKind>> = {
  book: "taken",
  admin_assign: "taken",
  unlock_done: "opened",
  release: "released",
  admin_release: "released",
  extend: "extended",
  assignment_expired: "expired",
};

const ACTIVITY_ACTIONS = Object.keys(ACTIVITY_KIND);

export type LockerActivity = {
  readonly id: number;
  readonly lockerId: string;
  readonly lockerLabel: string;
  readonly kind: LockerActivityKind;
  readonly createdAt: string;
};

/** Successful locker actions from the audit log, newest first. */
export function listLockerActivity(
  db: Database,
  limit: number,
): LockerActivity[] {
  const placeholders = ACTIVITY_ACTIONS.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT a.id, a.action, a.locker_id, COALESCE(l.label, a.locker_id) AS label,
              a.created_at
       FROM audit_log a LEFT JOIN lockers l ON l.id = a.locker_id
       WHERE a.result = 'ok' AND a.locker_id IS NOT NULL
         AND a.action IN (${placeholders})
       ORDER BY a.id DESC LIMIT ?`,
    )
    .all(...ACTIVITY_ACTIONS, limit) as {
    id: number;
    action: string;
    locker_id: string;
    label: string;
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    lockerId: r.locker_id,
    lockerLabel: r.label,
    kind: ACTIVITY_KIND[r.action]!,
    createdAt: r.created_at,
  }));
}

const HOUR_MS = 60 * 60 * 1000;
const MAX_HOURS = 24 * 7;

export type HourlyUsage = {
  /** Start of the hour, ISO. The last entry is the current hour. */
  readonly hourStart: string;
  /** Lockers in use at any moment during that hour. */
  readonly count: number;
};

/**
 * How many lockers were in use during each of the last `hours` hours,
 * from assignment start and end times. Released rentals end at the release
 * time; active and expired ones at their scheduled end. Hours are whole UTC hours,
 * which are also whole local hours in every Indonesian time zone.
 */
export function lockersInUseByHour(
  db: Database,
  now: Date,
  hours: number,
): HourlyUsage[] {
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) {
    throw new RangeError(`hours must be 1 to ${MAX_HOURS}`);
  }
  const currentHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const windowStart = currentHour - (hours - 1) * HOUR_MS;
  const rows = db
    .prepare(
      "SELECT locker_id, starts_at, ends_at FROM assignments WHERE starts_at < ? AND ends_at > ?",
    )
    .all(iso(new Date(currentHour + HOUR_MS)), iso(new Date(windowStart))) as {
    locker_id: string;
    starts_at: string;
    ends_at: string;
  }[];
  const spans = rows.map((r) => ({
    lockerId: r.locker_id,
    start: Date.parse(r.starts_at),
    end: Date.parse(r.ends_at),
  }));
  return Array.from({ length: hours }, (_, i) => {
    const from = windowStart + i * HOUR_MS;
    const to = from + HOUR_MS;
    const inUse = new Set(
      spans.filter((s) => s.start < to && s.end > from).map((s) => s.lockerId),
    );
    return { hourStart: iso(new Date(from)), count: inUse.size };
  });
}

/** When the PLC loop last reported the PLC going silent, or null. */
export function lastPlcOfflineAt(db: Database): string | null {
  const row = db
    .prepare(
      "SELECT created_at FROM events WHERE kind = 'plc_offline' ORDER BY id DESC LIMIT 1",
    )
    .get() as { created_at: string } | undefined;
  return row?.created_at ?? null;
}
