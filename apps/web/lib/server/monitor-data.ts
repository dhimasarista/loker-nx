import {
  countRegisteredUsers,
  getGatewayStatus,
  lastPlcOfflineAt,
  listLockerActivity,
  listMonitorLockers,
  lockersInUseByHour,
  type Database,
  type DoorState,
} from "@loker/core";
import type { LockerStatus } from "@loker/contracts";
import {
  activityLine,
  formatClock,
  formatHour,
  formatRemaining,
  formatShortTime,
} from "@/lib/monitor-format";

export const ACTIVITY_LIMIT = 8;
export const USAGE_HOURS = 24;
/** Rentals ending within this window are listed under "Segera berakhir". */
export const ENDING_SOON_MS = 24 * 60 * 60 * 1000;

export type MonitorTile = {
  readonly id: string;
  readonly label: string;
  readonly status: LockerStatus;
  readonly door: DoorState;
  /** "sisa 2 hari" while in use, otherwise null. */
  readonly remaining: string | null;
};

export type SystemState = {
  readonly gatewayOnline: boolean;
  readonly plcOnline: boolean;
  /** HH:MM:SS of the last gateway heartbeat, null if it never connected. */
  readonly gatewaySeen: string | null;
  /** HH:MM of the last plc_offline event, only while the PLC is offline. */
  readonly plcOfflineSince: string | null;
};

/** Which single figure wears the Signal color, if any. */
export type Attention = "system" | "doors" | null;

export type MonitorData = {
  readonly tiles: readonly MonitorTile[];
  readonly counts: {
    readonly total: number;
    readonly inUse: number;
    readonly available: number;
    readonly disabled: number;
    readonly doorsOpen: number;
    readonly users: number;
  };
  readonly system: SystemState;
  readonly attention: Attention;
  readonly endingSoon: readonly {
    readonly id: string;
    readonly label: string;
    readonly remaining: string;
  }[];
  readonly activity: readonly {
    readonly id: number;
    readonly text: string;
    readonly time: string;
  }[];
  /** Empty when no locker was in use during the window: no chart then. */
  readonly usage: readonly { readonly hour: string; readonly count: number }[];
  readonly updated: string;
};

function systemState(db: Database, now: Date, timeZone?: string): SystemState {
  const gateway = getGatewayStatus(db, now);
  const offlineAt = gateway.plcOnline ? null : lastPlcOfflineAt(db);
  return {
    gatewayOnline: gateway.online,
    plcOnline: gateway.plcOnline,
    gatewaySeen: gateway.seenAt ? formatClock(gateway.seenAt, timeZone) : null,
    plcOfflineSince:
      gateway.online && offlineAt
        ? formatShortTime(offlineAt, now, timeZone)
        : null,
  };
}

export function loadMonitor(
  db: Database,
  now: Date,
  timeZone?: string,
): MonitorData {
  const lockers = listMonitorLockers(db, now);
  const tiles = lockers.map((l) => ({
    id: l.id,
    label: l.label,
    status: l.status,
    door: l.door,
    remaining:
      l.status === "assigned" && l.endsAt
        ? formatRemaining(l.endsAt, now)
        : null,
  }));
  const counts = {
    total: lockers.length,
    inUse: lockers.filter((l) => l.status === "assigned").length,
    available: lockers.filter((l) => l.status === "available").length,
    disabled: lockers.filter((l) => l.status === "disabled").length,
    doorsOpen: lockers.filter((l) => l.door === "open").length,
    users: countRegisteredUsers(db),
  };
  const system = systemState(db, now, timeZone);
  const systemDown = !system.gatewayOnline || !system.plcOnline;
  const attention: Attention =
    lockers.length > 0 && systemDown
      ? "system"
      : counts.doorsOpen > 0
        ? "doors"
        : null;
  const endingSoon = lockers
    .filter(
      (l) =>
        l.status === "assigned" &&
        l.endsAt !== null &&
        Date.parse(l.endsAt) - now.getTime() <= ENDING_SOON_MS,
    )
    .sort((a, b) => Date.parse(a.endsAt!) - Date.parse(b.endsAt!))
    .map((l) => ({
      id: l.id,
      label: l.label,
      remaining: formatRemaining(l.endsAt!, now),
    }));
  const activity = listLockerActivity(db, ACTIVITY_LIMIT).map((a) => ({
    id: a.id,
    text: activityLine(a.lockerLabel, a.kind),
    time: formatShortTime(a.createdAt, now, timeZone),
  }));
  const hourly = lockersInUseByHour(db, now, USAGE_HOURS);
  const usage = hourly.some((h) => h.count > 0)
    ? hourly.map((h) => ({
        hour: formatHour(h.hourStart, timeZone),
        count: h.count,
      }))
    : [];
  return {
    tiles,
    counts,
    system,
    attention,
    endingSoon,
    activity,
    usage,
    updated: formatClock(now.toISOString(), timeZone),
  };
}
