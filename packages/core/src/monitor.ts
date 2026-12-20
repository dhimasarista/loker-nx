import { MAX_LOCKERS, type LockerStatus } from "@loker/contracts";
import type { Database } from "./database.js";
import type { DoorState } from "./lockers.js";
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
};

export function listMonitorLockers(db: Database): MonitorLocker[] {
  return db
    .prepare("SELECT id, label, status, door FROM lockers ORDER BY id")
    .all() as MonitorLocker[];
}

export type HmiLockerState = "available" | "used" | "disabled";

export type HmiLockerCell = {
  readonly id: string;
  readonly label: string;
  /**
   * available: free and its door not open, so it can be chosen for Simpan.
   * used: held by someone, or free but its door is open (not choosable).
   * disabled: switched off by an admin.
   */
  readonly state: HmiLockerState;
};

/**
 * The HMI's locker cells: at most MAX_LOCKERS, ordered by id (an older
 * database with more lockers shows the first six). Nothing about who uses
 * them. "available" matches exactly what scanBarcode accepts for Simpan.
 */
export function listHmiLockers(db: Database): HmiLockerCell[] {
  const rows = db
    .prepare(
      `SELECT l.id, l.label, l.status, l.door,
              EXISTS (
                SELECT 1 FROM assignments a
                WHERE a.locker_id = l.id AND a.status = 'active'
              ) AS held
       FROM lockers l ORDER BY l.id LIMIT ?`,
    )
    .all(MAX_LOCKERS) as {
    id: string;
    label: string;
    status: LockerStatus;
    door: DoorState;
    held: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    state:
      r.status === "disabled"
        ? "disabled"
        : r.status === "available" && r.door !== "open" && r.held === 0
          ? "available"
          : "used",
  }));
}

/** Accounts that can sign in (disabled ones excluded), admins included. */
export function countRegisteredUsers(db: Database): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE disabled_at IS NULL")
    .get() as { n: number };
  return row.n;
}

export type LockerActivityKind = "taken" | "opened" | "stored" | "released";

const ACTIVITY_KIND: Readonly<Record<string, LockerActivityKind>> = {
  scan_assign: "taken",
  unlock_done: "opened",
  door_stored: "stored",
  door_released: "released",
  admin_release: "released",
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
 * from assignment start and release times. An active assignment is in use
 * up to now; history rows from the booking flow ended at their stored end
 * (released_at, copied by the migration). Hours are whole UTC hours,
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
      `SELECT locker_id, starts_at, released_at FROM assignments
       WHERE starts_at < ? AND (released_at IS NULL OR released_at > ?)`,
    )
    .all(iso(new Date(currentHour + HOUR_MS)), iso(new Date(windowStart))) as {
    locker_id: string;
    starts_at: string;
    released_at: string | null;
  }[];
  const spans = rows.map((r) => ({
    lockerId: r.locker_id,
    start: Date.parse(r.starts_at),
    end: r.released_at ? Date.parse(r.released_at) : Infinity,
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
