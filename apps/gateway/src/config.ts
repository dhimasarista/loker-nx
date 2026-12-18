import { isIP } from "node:net";
import path from "node:path";
import {
  MailConfigError,
  readMailConfig,
  type MailConfig,
} from "@loker/mailer";

export type DriverKind = "simulated" | "modbus" | "modbus-server";
export type ModbusTransport = "tcp" | "rtu";

export type ModbusConfig = {
  readonly transport: ModbusTransport;
  readonly host: string | null;
  readonly port: number;
  readonly serialPath: string | null;
  readonly baud: number;
  readonly unitId: number;
  readonly timeoutMs: number;
};

/** DRIVER=modbus-server: we listen, the PLC connects as Modbus client. */
export type ModbusServerConfig = {
  readonly host: string;
  readonly port: number;
  /** Door state of door input N is written by the PLC at coil offset + N. */
  readonly doorOffset: number;
  /** "In use" LED of the locker on coil N is at offset + N; null = off. */
  readonly ledOffset: number | null;
  readonly onlineMs: number;
  /**
   * Answer every unit id. Otherwise only MODBUS_UNIT_ID and 255 (the
   * Modbus TCP "no unit addressing" id) are answered.
   */
  readonly unitAny: boolean;
  /** Static override: only these IPs are served; empty = admin approval decides. */
  readonly allow: readonly string[];
};

export type GatewayConfig = {
  readonly dbPath: string;
  readonly driver: DriverKind;
  readonly pollMs: number;
  readonly simAutoCloseMs: number;
  readonly modbus: ModbusConfig;
  readonly modbusServer: ModbusServerConfig;
  readonly backupDir: string;
  readonly backupKeep: number;
  /** null when SMTP_HOST is unset: no alert emails. */
  readonly mail: MailConfig | null;
  readonly alertAfterMs: number;
};

export const MIN_POLL_MS = 50;

export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`invalid gateway configuration:\n- ${issues.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Reads the gateway variables from the runtime contract. Collects every
 * problem before failing so one restart fixes all of them.
 */
export function loadConfig(
  env: Env = process.env,
  cwd: string = process.cwd(),
): GatewayConfig {
  const issues: string[] = [];
  const read = new EnvReader(env, issues);

  const dbPath = path.resolve(
    cwd,
    read.text("LOKER_DB_PATH") ?? "../../data/loker.db",
  );
  const driver = read.oneOf(
    "DRIVER",
    ["simulated", "modbus", "modbus-server"],
    "simulated",
  );
  const pollMs = read.int("POLL_MS", 200, MIN_POLL_MS, 60_000);
  const simAutoCloseMs = read.int("SIM_AUTO_CLOSE_MS", 5000, 0, 3_600_000);
  const modbus: ModbusConfig = {
    transport: read.oneOf("MODBUS_TRANSPORT", ["tcp", "rtu"], "tcp"),
    host: read.text("MODBUS_HOST"),
    port: read.int("MODBUS_PORT", 502, 1, 65_535),
    serialPath: read.text("MODBUS_SERIAL_PATH"),
    baud: read.int("MODBUS_BAUD", 9600, 300, 921_600),
    unitId: read.int("MODBUS_UNIT_ID", 1, 0, 255),
    timeoutMs: read.int("MODBUS_TIMEOUT_MS", 1000, 50, 60_000),
  };
  if (driver === "modbus") {
    if (modbus.transport === "tcp" && !modbus.host) {
      issues.push("MODBUS_HOST is required when MODBUS_TRANSPORT=tcp");
    }
    if (modbus.transport === "rtu" && !modbus.serialPath) {
      issues.push("MODBUS_SERIAL_PATH is required when MODBUS_TRANSPORT=rtu");
    }
  }
  const modbusServer = readModbusServer(read, issues);
  const backupText = read.text("BACKUP_DIR");
  const backupDir = backupText
    ? path.resolve(cwd, backupText)
    : path.join(path.dirname(dbPath), "backups");
  const backupKeep = read.int("BACKUP_KEEP", 14, 1, 3650);
  const alertAfterMs = read.int("ALERT_AFTER_MS", 60_000, 0, 86_400_000);
  let mail: MailConfig | null = null;
  try {
    mail = readMailConfig(env);
  } catch (error) {
    if (!(error instanceof MailConfigError)) throw error;
    issues.push(...error.issues);
  }

  if (issues.length > 0) throw new ConfigError(issues);
  return {
    dbPath,
    driver,
    pollMs,
    simAutoCloseMs,
    modbus,
    modbusServer,
    backupDir,
    backupKeep,
    mail,
    alertAfterMs,
  };
}

function readModbusServer(
  read: EnvReader,
  issues: string[],
): ModbusServerConfig {
  const allow = (read.text("MODBUS_SERVER_ALLOW") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  for (const entry of allow) {
    if (isIP(entry) === 0) {
      issues.push(
        `MODBUS_SERVER_ALLOW entries must be IP addresses, got "${entry}"`,
      );
    }
  }
  const doorOffset = read.int("MODBUS_SERVER_DOOR_OFFSET", 1000, 0, 65_535);
  const led = read.int("MODBUS_SERVER_LED_OFFSET", 2000, 0, 65_535);
  if (led !== 0 && led === doorOffset) {
    issues.push(
      "MODBUS_SERVER_LED_OFFSET must differ from MODBUS_SERVER_DOOR_OFFSET",
    );
  }
  return {
    host: read.text("MODBUS_SERVER_HOST") ?? "0.0.0.0",
    port: read.int("MODBUS_SERVER_PORT", 502, 1, 65_535),
    doorOffset,
    ledOffset: led === 0 ? null : led,
    onlineMs: read.int("MODBUS_SERVER_ONLINE_MS", 10_000, 100, 3_600_000),
    unitAny: read.bool("MODBUS_SERVER_UNIT_ANY", false),
    allow,
  };
}

class EnvReader {
  constructor(
    private readonly env: Env,
    private readonly issues: string[],
  ) {}

  /** Trimmed value, or null when unset or blank. */
  text(name: string): string | null {
    const value = this.env[name]?.trim();
    return value ? value : null;
  }

  int(name: string, fallback: number, min: number, max: number): number {
    const raw = this.text(name);
    if (raw === null) return fallback;
    const value = /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      this.issues.push(
        `${name} must be an integer from ${min} to ${max}, got "${raw}"`,
      );
      return fallback;
    }
    return value;
  }

  bool(name: string, fallback: boolean): boolean {
    const raw = this.text(name);
    if (raw === null) return fallback;
    const value = raw.toLowerCase();
    if (["true", "1", "yes"].includes(value)) return true;
    if (["false", "0", "no"].includes(value)) return false;
    this.issues.push(`${name} must be true or false, got "${raw}"`);
    return fallback;
  }

  oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
    const raw = this.text(name);
    if (raw === null) return fallback;
    const match = allowed.find((option) => option === raw.toLowerCase());
    if (match === undefined) {
      this.issues.push(
        `${name} must be one of ${allowed.join(", ")}, got "${raw}"`,
      );
      return fallback;
    }
    return match;
  }
}
