import type { Database } from "./database.js";
import { getPlcSettings } from "./plc-settings.js";
import { iso } from "./result.js";

/**
 * A door left open for a long time. The door timestamps live on the locker
 * row (door_open_at, door_closed_at) and the warning is worked out on read,
 * so a changed setting applies at once and nothing here needs a timer.
 */

export const DEFAULT_DOOR_OPEN_WARN_S = 60;
export const MIN_DOOR_OPEN_WARN_S = 10;
export const MAX_DOOR_OPEN_WARN_S = 3600;
export const DEFAULT_DOOR_CLEAR_HOLD_S = 3;
export const MIN_DOOR_CLEAR_HOLD_S = 0;
export const MAX_DOOR_CLEAR_HOLD_S = 60;

const MS = 1000;

export type DoorWarnSettings = {
  readonly warnMs: number;
  readonly holdMs: number;
};

function readSeconds(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const text = raw?.trim();
  if (!text || !/^\d+$/.test(text)) return fallback;
  const value = Number(text);
  return value >= min && value <= max ? value : fallback;
}

/**
 * DOOR_OPEN_WARN_S and DOOR_CLEAR_HOLD_S: the saved setting first, then the
 * environment, then the default. A value out of range counts as unset.
 */
export function getDoorWarnSettings(
  db: Database,
  env: Readonly<Record<string, string | undefined>> = process.env,
): DoorWarnSettings {
  const saved = getPlcSettings(db);
  const warn = readSeconds(
    saved.DOOR_OPEN_WARN_S ?? env.DOOR_OPEN_WARN_S,
    DEFAULT_DOOR_OPEN_WARN_S,
    MIN_DOOR_OPEN_WARN_S,
    MAX_DOOR_OPEN_WARN_S,
  );
  const hold = readSeconds(
    saved.DOOR_CLEAR_HOLD_S ?? env.DOOR_CLEAR_HOLD_S,
    DEFAULT_DOOR_CLEAR_HOLD_S,
    MIN_DOOR_CLEAR_HOLD_S,
    MAX_DOOR_CLEAR_HOLD_S,
  );
  return { warnMs: warn * MS, holdMs: hold * MS };
}

/** A door shut again this soon after a long opening counts as the same opening. */
const REJOIN_MS = MAX_DOOR_CLEAR_HOLD_S * MS;
const MIN_REJOIN_OPEN_MS = MIN_DOOR_OPEN_WARN_S * MS;

/**
 * Called by applyDoorStates for every known reading (never for unknown):
 * remembers since when a door is open, and when it was shut again. A door
 * first seen open starts counting now, so nothing is counted from before
 * the system knew about it.
 */
export function noteDoorReading(
  db: Database,
  lockerId: string,
  door: "open" | "closed",
  now: Date,
): void {
  const row = db
    .prepare("SELECT door_open_at, door_closed_at FROM lockers WHERE id = ?")
    .get(lockerId) as
    | { door_open_at: string | null; door_closed_at: string | null }
    | undefined;
  if (!row) return;
  const at = iso(now);
  if (door === "closed") {
    if (row.door_open_at !== null && row.door_closed_at === null) {
      db.prepare("UPDATE lockers SET door_closed_at = ? WHERE id = ?").run(
        at,
        lockerId,
      );
    }
    return;
  }
  if (row.door_open_at !== null && row.door_closed_at === null) return;
  const rejoin =
    row.door_open_at !== null &&
    row.door_closed_at !== null &&
    now.getTime() - Date.parse(row.door_closed_at) < REJOIN_MS &&
    Date.parse(row.door_closed_at) - Date.parse(row.door_open_at) >=
      MIN_REJOIN_OPEN_MS;
  db.prepare(
    "UPDATE lockers SET door_open_at = ?, door_closed_at = NULL WHERE id = ?",
  ).run(rejoin ? row.door_open_at : at, lockerId);
}

/**
 * Labels of the lockers that keep the HMI locked, in locker order; empty
 * means no warning. A locker counts while its door is open past the limit,
 * and for the hold time after it was shut, so the screen does not flicker.
 * A door in the unknown state (PLC offline) never counts.
 */
export function listDoorWarnings(
  db: Database,
  now: Date,
  settings: DoorWarnSettings = getDoorWarnSettings(db),
): string[] {
  const rows = db
    .prepare(
      "SELECT label, door, door_open_at, door_closed_at FROM lockers ORDER BY id",
    )
    .all() as {
    label: string;
    door: string;
    door_open_at: string | null;
    door_closed_at: string | null;
  }[];
  const t = now.getTime();
  return rows
    .filter((r) => {
      if (r.door_open_at === null) return false;
      const openAt = Date.parse(r.door_open_at);
      if (r.door === "open") return t - openAt >= settings.warnMs;
      if (r.door !== "closed" || r.door_closed_at === null) return false;
      const closedAt = Date.parse(r.door_closed_at);
      return (
        closedAt - openAt >= settings.warnMs && t - closedAt < settings.holdMs
      );
    })
    .map((r) => r.label);
}

export const DOOR_OPEN_MESSAGE =
  "Ada pintu yang belum tertutup, mohon tutup dulu";
