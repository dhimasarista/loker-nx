import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { iso } from "./result.js";

/**
 * The connection parameters an admin edits on the Sistem page. Each one is
 * the name of the environment variable it overrides, so one parser reads
 * both. A blank or missing row means "use the environment, then the default".
 */
export const PLC_SETTING_KEYS = [
  "DRIVER",
  "S7_HOST",
  "S7_PORT",
  "S7_RACK",
  "S7_SLOT",
  "S7_STORE_BYTE",
  "S7_TAKE_BYTE",
  "S7_DOOR_BYTE",
  "S7_OCCUPIED_BYTE",
  "S7_PULSE_MS",
  "S7_DOOR_DEBOUNCE_MS",
  "S7_DOOR_OPEN_LEVEL",
  "S7_TIMEOUT_MS",
  "S7_EXTRA_SIGNALS",
  "S7_HEARTBEAT_TIMEOUT_S",
  "S7_DONE_TIMEOUT_MS",
  "POLL_MS",
  "DOOR_OPEN_WARN_S",
  "DOOR_CLEAR_HOLD_S",
] as const;

/**
 * Settings of the retired data block protocol (DB word Cmd/Fb). They are
 * ignored when read and deleted on the next save, so a database that still
 * holds them starts up and saves without trouble.
 */
export const LEGACY_PLC_SETTING_KEYS = [
  "S7_DB",
  "S7_CMD_OFFSET",
  "S7_FB_OFFSET",
] as const;

/**
 * Settings the Sistem form does not show. A save that does not mention them
 * leaves what is stored untouched (a blank value still removes it).
 */
const KEPT_WHEN_ABSENT: ReadonlySet<string> = new Set([
  "S7_DOOR_OPEN_LEVEL",
  "DOOR_OPEN_WARN_S",
  "DOOR_CLEAR_HOLD_S",
]);

export type PlcSettingKey = (typeof PLC_SETTING_KEYS)[number];
export type PlcSettings = Readonly<Partial<Record<PlcSettingKey, string>>>;

export function getPlcSettings(db: Database): PlcSettings {
  const rows = db.prepare("SELECT key, value FROM plc_settings").all() as {
    key: string;
    value: string;
  }[];
  const known = new Set<string>(PLC_SETTING_KEYS);
  const settings: Partial<Record<PlcSettingKey, string>> = {};
  for (const row of rows) {
    if (known.has(row.key)) settings[row.key as PlcSettingKey] = row.value;
  }
  return settings;
}

/** Replaces every setting at once; blank values are removed. */
export function savePlcSettings(
  db: Database,
  values: PlcSettings,
  actor: string,
  now: Date,
): void {
  transaction(db, () => {
    for (const key of PLC_SETTING_KEYS) {
      if (values[key] === undefined && KEPT_WHEN_ABSENT.has(key)) continue;
      const value = values[key]?.trim() ?? "";
      if (value === "") {
        db.prepare("DELETE FROM plc_settings WHERE key = ?").run(key);
        continue;
      }
      db.prepare(
        `INSERT INTO plc_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).run(key, value, iso(now));
    }
    for (const key of LEGACY_PLC_SETTING_KEYS) {
      db.prepare("DELETE FROM plc_settings WHERE key = ?").run(key);
    }
    appendAudit(db, { actor, action: "plc_settings_save", result: "ok" }, now);
  });
}
