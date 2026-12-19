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
  "MODBUS_TRANSPORT",
  "MODBUS_HOST",
  "MODBUS_PORT",
  "MODBUS_SERIAL_PATH",
  "MODBUS_BAUD",
  "MODBUS_UNIT_ID",
  "MODBUS_SERVER_HOST",
  "MODBUS_SERVER_PORT",
  "POLL_MS",
] as const;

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
    appendAudit(db, { actor, action: "plc_settings_save", result: "ok" }, now);
  });
}
