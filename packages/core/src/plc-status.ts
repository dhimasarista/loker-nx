import { onDoorClosed } from "./door-close.js";
import { noteDoorReading } from "./door-warning.js";
import { appendEvent } from "./events.js";
import { transaction, type Database } from "./database.js";
import type { DoorState } from "./lockers.js";
import { iso } from "./result.js";

/**
 * The PLC loop beats every poll (~200 ms); 5 s of silence means it stopped
 * (the web process is down or its PLC runtime did not start).
 */
export const HEARTBEAT_STALE_MS = 5000;

/** Written by releasePlcRuntime: the next runtime may claim at once. */
const RELEASED = "released";
/** seen_at of a row created by the info write before any heartbeat. */
const NEVER = "1970-01-01T00:00:00.000Z";

export type PlcStatus = {
  /** The loop is beating and the PLC link is up. */
  readonly online: boolean;
  /** The loop is beating; unlocks and I/O requests are accepted. */
  readonly loopRunning: boolean;
  /** Last heartbeat, null if no loop ever ran on this database. */
  readonly seenAt: string | null;
};

/**
 * One PLC loop per database. Writes the heartbeat when `owner` holds the
 * row, the row was released, or the last heartbeat is stale, and returns
 * whether it did. A second runtime on the same database (another web
 * process, a forgotten dev server) therefore stands by instead of writing
 * over the first one's status and racing it for commands.
 */
export function recordHeartbeat(
  db: Database,
  plcOnline: boolean,
  now: Date,
  owner = "local",
): boolean {
  const staleBefore = iso(new Date(now.getTime() - HEARTBEAT_STALE_MS));
  const result = db
    .prepare(
      `INSERT INTO plc_status (id, seen_at, plc_online, owner) VALUES (1, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE
         SET seen_at = excluded.seen_at, plc_online = excluded.plc_online,
             owner = excluded.owner
         WHERE plc_status.owner IS excluded.owner
            OR plc_status.owner = ?
            OR plc_status.seen_at <= ?`,
    )
    .run(iso(now), plcOnline ? 1 : 0, owner, RELEASED, staleBefore);
  return Number(result.changes) > 0;
}

/** On a clean stop: the PLC reads offline now and another loop may claim. */
export function releasePlcRuntime(db: Database, owner: string): void {
  db.prepare(
    "UPDATE plc_status SET owner = ?, plc_online = 0 WHERE id = 1 AND owner = ?",
  ).run(RELEASED, owner);
}

/** One bit of an optional extra feedback signal, as the PLC link last read it. */
export type ExtraFeedbackInfo = {
  readonly key: string;
  readonly label: string;
  readonly kind: "info" | "fault" | "heartbeat" | "done";
  readonly scope: "global" | "locker";
  /** "M22.3" */
  readonly address: string;
  /** 1..6 for a locker-scope signal. */
  readonly locker: number | null;
  /** After polarity; null = unknown (PLC offline or not read yet). */
  readonly active: boolean | null;
  /** Epoch ms of the last change seen, null = none yet. */
  readonly changedAt: number | null;
  readonly raw: boolean | null;
};

/**
 * What the PLC link is, for the admin Sistem page. Written on start and
 * whenever the link changes, never on every beat.
 */
export type PlcLinkInfo = {
  readonly driver: "simulated" | "s7";
  /** "s7 192.168.0.10:102 rack 0 slot 1", or "simulator". */
  readonly endpoint: string;
  /** DRIVER=s7: the Merker bytes of the four bit groups and the pulse length. */
  readonly s7?: {
    readonly storeByte: number;
    readonly takeByte: number;
    readonly doorByte: number;
    readonly occupiedByte: number;
    readonly pulseMs: number;
    /** Absent in info stored by an older version. */
    readonly doorDebounceMs?: number;
    /** Door bit value that means open; absent in info stored by an older version. */
    readonly doorOpenLevel?: 0 | 1;
  } | null;
  readonly pollMs: number;
  readonly startedAt: string;
  readonly lockersLoaded: number;
  readonly lastError: string | null;
  readonly lastErrorAt: string | null;
  /**
   * DRIVER=s7: the last complete S7 exchange when the info was written.
   * The loop refreshes it every few seconds, not on every poll.
   */
  readonly lastExchangeAt?: string | null;
  /** Only present when extra feedback signals are configured. */
  readonly extraFeedback?: readonly ExtraFeedbackInfo[];
};

/** Never touches the heartbeat, so it cannot claim or keep the loop slot. */
export function recordPlcLinkInfo(db: Database, info: PlcLinkInfo): void {
  db.prepare(
    `INSERT INTO plc_status (id, seen_at, plc_online, info) VALUES (1, ?, 0, ?)
     ON CONFLICT (id) DO UPDATE SET info = excluded.info`,
  ).run(NEVER, JSON.stringify(info));
}

export function getPlcLinkInfo(db: Database): PlcLinkInfo | null {
  const row = db.prepare("SELECT info FROM plc_status WHERE id = 1").get() as
    { info: string | null } | undefined;
  if (!row?.info) return null;
  try {
    return JSON.parse(row.info) as PlcLinkInfo;
  } catch {
    return null;
  }
}

export function getPlcStatus(db: Database, now: Date): PlcStatus {
  const row = db
    .prepare("SELECT seen_at, plc_online FROM plc_status WHERE id = 1")
    .get() as { seen_at: string; plc_online: number } | undefined;
  if (!row || row.seen_at === NEVER) {
    return { online: false, loopRunning: false, seenAt: null };
  }
  const fresh = now.getTime() - Date.parse(row.seen_at) < HEARTBEAT_STALE_MS;
  return {
    online: fresh && row.plc_online === 1,
    loopRunning: fresh,
    seenAt: row.seen_at,
  };
}

export type DoorReading = {
  readonly lockerId: string;
  readonly door: DoorState;
};

/**
 * Stores what the PLC reports and emits door_open / door_closed for every
 * real change. The PLC is the source of truth, including right after a
 * reboot. A reading is compared with the LAST KNOWN state (`last_door`), not
 * with the row's door, which is 'unknown' during an outage: coming back with
 * the same state writes no event, a door that changed meanwhile writes one.
 * An open -> closed change of the last known state moves the locker's
 * assignment on (onDoorClosed), also across an outage; a locker never read
 * before has no last known state, so nothing closes from 'unknown'.
 * Returns the number of events written.
 */
export function applyDoorStates(
  db: Database,
  readings: readonly DoorReading[],
  now: Date,
): number {
  return transaction(db, () => {
    let events = 0;
    for (const reading of readings) {
      const row = db
        .prepare("SELECT door, last_door FROM lockers WHERE id = ?")
        .get(reading.lockerId) as
        { door: DoorState; last_door: "open" | "closed" | null } | undefined;
      if (!row) continue;
      if (reading.door === "unknown") {
        if (row.door !== "unknown") {
          db.prepare("UPDATE lockers SET door = 'unknown' WHERE id = ?").run(
            reading.lockerId,
          );
        }
        continue;
      }
      if (row.door !== reading.door || row.last_door !== reading.door) {
        db.prepare(
          "UPDATE lockers SET door = ?, last_door = ? WHERE id = ?",
        ).run(reading.door, reading.door, reading.lockerId);
      }
      noteDoorReading(db, reading.lockerId, reading.door, now);
      const known = row.last_door;
      if (known === reading.door) continue;
      if (known === "open" && reading.door === "closed") {
        onDoorClosed(db, reading.lockerId, now);
      }
      appendEvent(
        db,
        {
          lockerId: reading.lockerId,
          kind: reading.door === "open" ? "door_open" : "door_closed",
        },
        now,
      );
      events++;
    }
    return events;
  });
}

/** Called when the PLC stops answering: doors become unknown, one event. */
export function markPlcOffline(db: Database, reason: string, now: Date): void {
  transaction(db, () => {
    db.prepare("UPDATE lockers SET door = 'unknown'").run();
    appendEvent(
      db,
      { lockerId: null, kind: "plc_offline", payload: { reason } },
      now,
    );
  });
}
