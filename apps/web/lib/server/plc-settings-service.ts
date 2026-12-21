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
    S7_HOST: config.s7.host ?? "",
    S7_PORT: String(config.s7.port),
    S7_RACK: String(config.s7.rack),
    S7_SLOT: String(config.s7.slot),
    S7_STORE_BYTE: String(config.s7.storeByte),
    S7_TAKE_BYTE: String(config.s7.takeByte),
    S7_DOOR_BYTE: String(config.s7.doorByte),
    S7_OCCUPIED_BYTE: String(config.s7.occupiedByte),
    S7_PULSE_MS: String(config.s7.pulseMs),
    S7_TIMEOUT_MS: String(config.s7.timeoutMs),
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
    return errorState("Admins only");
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
  return okState("Settings saved");
}
