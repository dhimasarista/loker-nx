import {
  countRegisteredUsers,
  dataSince,
  getGatewayStatus,
  lastPlcOfflineAt,
  listLockerActivity,
  listMonitorLockers,
  lockersInUseAt,
  lockersInUseByHour,
  usersRegisteredByDay,
  type Database,
  type DoorState,
  type MonitorLocker,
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
/** Days of new-account counts behind the Pengguna terdaftar sparkline. */
export const REGISTRATION_DAYS = 14;
/** Window for the "+N dalam 7 hari" chip on Pengguna terdaftar. */
export const NEW_USERS_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MonitorTile = {
  readonly id: string;
  readonly label: string;
  readonly status: LockerStatus;
  readonly door: DoorState;
  /** "sisa 2 hari" while in use, otherwise null. */
  readonly remaining: string | null;
  /** In use and ending within ENDING_SOON_MS. */
  readonly endingSoon: boolean;
};

/**
 * Series and comparisons behind the figure cards. A comparison is null when
 * the database holds no records from that far back, so no chip is shown.
 */
export type MonitorTrends = {
  /** Lockers in use exactly 24 hours ago. */
  readonly inUseDayAgo: number | null;
  /** Accounts created in the last NEW_USERS_DAYS days. */
  readonly newUsersWeek: number | null;
  /** New accounts per rolling day, oldest first, REGISTRATION_DAYS long. */
  readonly registrations: readonly number[];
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
  readonly trends: MonitorTrends;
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

/** The comparison point exists only if the database already held records. */
function existedAt(since: string | null, moment: number): boolean {
  return since !== null && Date.parse(since) <= moment;
}

function trendsOf(db: Database, now: Date): MonitorTrends {
  const since = dataSince(db);
  const dayAgo = now.getTime() - DAY_MS;
  const registrations = usersRegisteredByDay(db, now, REGISTRATION_DAYS).map(
    (d) => d.count,
  );
  const lastWeek = registrations
    .slice(-NEW_USERS_DAYS)
    .reduce((sum, n) => sum + n, 0);
  return {
    inUseDayAgo: existedAt(since, dayAgo)
      ? lockersInUseAt(db, new Date(dayAgo))
      : null,
    newUsersWeek: existedAt(since, now.getTime() - NEW_USERS_DAYS * DAY_MS)
      ? lastWeek
      : null,
    registrations,
  };
}

function endsSoon(l: MonitorLocker, now: Date): boolean {
  return (
    l.status === "assigned" &&
    l.endsAt !== null &&
    Date.parse(l.endsAt) - now.getTime() <= ENDING_SOON_MS
  );
}

function usageOf(db: Database, now: Date, timeZone?: string) {
  const hourly = lockersInUseByHour(db, now, USAGE_HOURS);
  return hourly.some((h) => h.count > 0)
    ? hourly.map((h) => ({
        hour: formatHour(h.hourStart, timeZone),
        count: h.count,
      }))
    : [];
}

function countsOf(db: Database, lockers: readonly MonitorLocker[]) {
  return {
    total: lockers.length,
    inUse: lockers.filter((l) => l.status === "assigned").length,
    available: lockers.filter((l) => l.status === "available").length,
    disabled: lockers.filter((l) => l.status === "disabled").length,
    doorsOpen: lockers.filter((l) => l.door === "open").length,
    users: countRegisteredUsers(db),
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
    endingSoon: endsSoon(l, now),
  }));
  const counts = countsOf(db, lockers);
  const system = systemState(db, now, timeZone);
  const systemDown = !system.gatewayOnline || !system.plcOnline;
  const attention: Attention =
    lockers.length > 0 && systemDown
      ? "system"
      : counts.doorsOpen > 0
        ? "doors"
        : null;
  const endingSoon = lockers
    .filter((l) => endsSoon(l, now))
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
  return {
    tiles,
    counts,
    system,
    attention,
    endingSoon,
    activity,
    usage: usageOf(db, now, timeZone),
    trends: trendsOf(db, now),
    updated: formatClock(now.toISOString(), timeZone),
  };
}
