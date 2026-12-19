import {
  PLC_SETTING_KEYS,
  getPlcSettings,
  savePlcSettings,
  type Database,
  type PlcSettings,
  type User,
} from "@loker/core";
import { ConfigError, type PlcConfig } from "@loker/plc-runtime/config";
import { errorState, okState, type ActionState } from "@/lib/action-state";
import { getPlcConfig } from "./env";

type Admin = Pick<User, "id" | "role">;

/** Environment first, then the values saved on the Sistem page on top. */
function withSettings(settings: PlcSettings): NodeJS.ProcessEnv {
  const saved = Object.fromEntries(
    Object.entries(settings).filter(([, value]) => value.trim() !== ""),
  );
  return { ...process.env, ...saved };
}

/** What the PLC runtime runs with: .env, overridden by the database. */
export function effectivePlcConfig(db: Database): PlcConfig {
  return getPlcConfig(withSettings(getPlcSettings(db)));
}

/** Form field values for the connection form, after env and defaults. */
export function connectionFormValues(
  config: PlcConfig,
): Record<(typeof PLC_SETTING_KEYS)[number], string> {
  return {
    DRIVER: config.driver,
    MODBUS_TRANSPORT: config.modbus.transport,
    MODBUS_HOST: config.modbus.host ?? "",
    MODBUS_PORT: String(config.modbus.port),
    MODBUS_SERIAL_PATH: config.modbus.serialPath ?? "",
    MODBUS_BAUD: String(config.modbus.baud),
    MODBUS_UNIT_ID: String(config.modbus.unitId),
    MODBUS_SERVER_HOST: config.modbusServer.host,
    MODBUS_SERVER_PORT: String(config.modbusServer.port),
    POLL_MS: String(config.pollMs),
  };
}

/** Admin only. Rejects what the runtime would refuse to start with. */
export function adminSavePlcSettings(
  db: Database,
  admin: Admin,
  values: PlcSettings,
  now: Date,
): ActionState {
  if (admin.role !== "admin") {
    return errorState("Hanya admin yang boleh melakukan ini");
  }
  try {
    getPlcConfig(withSettings(values));
  } catch (error) {
    if (error instanceof ConfigError) {
      return errorState(error.issues.join(". "));
    }
    throw error;
  }
  savePlcSettings(db, values, admin.id, now);
  return okState("Pengaturan disimpan");
}
