import { appendEvent } from "./events.js";
import { transaction, type Database } from "./database.js";
import type { DoorState } from "./lockers.js";
import { iso } from "./result.js";

/** The gateway beats every poll (~200 ms); 5 s of silence means it is down. */
export const GATEWAY_STALE_MS = 5000;

export type GatewayStatus = {
  readonly online: boolean;
  readonly plcOnline: boolean;
  readonly seenAt: string | null;
};

export function recordHeartbeat(
  db: Database,
  plcOnline: boolean,
  now: Date,
): void {
  db.prepare(
    `INSERT INTO gateway_status (id, seen_at, plc_online) VALUES (1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET seen_at = excluded.seen_at, plc_online = excluded.plc_online`,
  ).run(iso(now), plcOnline ? 1 : 0);
}

/**
 * What the gateway is connected to, for the admin Sistem page. Written on
 * start and whenever the PLC link changes, never on every beat.
 */
export type GatewayInfo = {
  readonly driver: "simulated" | "modbus" | "modbus-server";
  /**
   * "tcp 192.168.10.5:502", "rtu COM3 9600", "simulator", or for the Modbus
   * server mode the listen address, "listen 0.0.0.0:502".
   */
  readonly endpoint: string;
  readonly unitId: number | null;
  readonly pollMs: number;
  readonly startedAt: string;
  readonly lockersLoaded: number;
  readonly lastError: string | null;
  readonly lastErrorAt: string | null;
  /** Modbus server mode: address of the PLC client when the info was written. */
  readonly lastClient?: string | null;
};

export function recordGatewayInfo(
  db: Database,
  info: GatewayInfo,
  now: Date,
): void {
  db.prepare(
    `INSERT INTO gateway_status (id, seen_at, plc_online, info) VALUES (1, ?, 0, ?)
     ON CONFLICT (id) DO UPDATE SET info = excluded.info`,
  ).run(iso(now), JSON.stringify(info));
}

export function getGatewayInfo(db: Database): GatewayInfo | null {
  const row = db
    .prepare("SELECT info FROM gateway_status WHERE id = 1")
    .get() as { info: string | null } | undefined;
  if (!row?.info) return null;
  try {
    return JSON.parse(row.info) as GatewayInfo;
  } catch {
    return null;
  }
}

export function getGatewayStatus(db: Database, now: Date): GatewayStatus {
  const row = db
    .prepare("SELECT seen_at, plc_online FROM gateway_status WHERE id = 1")
    .get() as { seen_at: string; plc_online: number } | undefined;
  if (!row) return { online: false, plcOnline: false, seenAt: null };
  const fresh = now.getTime() - Date.parse(row.seen_at) < GATEWAY_STALE_MS;
  return {
    online: fresh,
    plcOnline: fresh && row.plc_online === 1,
    seenAt: row.seen_at,
  };
}

export type DoorReading = {
  readonly lockerId: string;
  readonly door: DoorState;
};

/**
 * Stores what the PLC reports and emits door_open / door_closed for every
 * change. The PLC is the source of truth, including right after a reboot.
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
        .prepare("SELECT door FROM lockers WHERE id = ?")
        .get(reading.lockerId) as { door: DoorState } | undefined;
      if (!row || row.door === reading.door) continue;
      db.prepare("UPDATE lockers SET door = ? WHERE id = ?").run(
        reading.door,
        reading.lockerId,
      );
      if (reading.door === "unknown") continue;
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
