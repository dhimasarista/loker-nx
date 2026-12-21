import {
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
): Record<string, string> {
  const { extra } = config.s7;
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
    S7_DOOR_DEBOUNCE_MS: String(config.s7.doorDebounceMs),
    S7_TIMEOUT_MS: String(config.s7.timeoutMs),
    POLL_MS: String(config.pollMs),
    // Only when extra signals are configured; the form shows defaults otherwise.
    ...(extra
      ? {
          S7_EXTRA_SIGNALS: JSON.stringify(
            extra.signals.map(
              ({ key, label, byte, bit, scope, kind, activeHigh }) => ({
                key,
                label,
                address: `M${byte}.${bit}`,
                scope,
                kind,
                activeHigh,
              }),
            ),
          ),
          S7_HEARTBEAT_TIMEOUT_S: String(extra.heartbeatTimeoutS),
          S7_DONE_TIMEOUT_MS: String(extra.doneTimeoutMs),
        }
      : {}),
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
