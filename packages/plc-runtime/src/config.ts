import { isIP } from "node:net";
import path from "node:path";

export type DriverKind = "simulated" | "s7";

/**
 * DRIVER=s7: loker-nx is the S7 client (S7comm over ISO-on-TCP, PUT/GET)
 * and polls the PLC's data block `dbLoker`.
 */
export type S7Config = {
  /** PLC IP address or host name; required for DRIVER=s7. */
  readonly host: string | null;
  readonly port: number;
  readonly rack: number;
  readonly slot: number;
  /** Data block number of dbLoker. */
  readonly db: number;
  /** Byte offset of the Cmd word (loker-nx writes). */
  readonly cmdOffset: number;
  /** Byte offset of the Fb word (the PLC writes). */
  readonly fbOffset: number;
  /** Bound for connect, read and write, each. */
  readonly timeoutMs: number;
};

export type PlcConfig = {
  readonly dbPath: string;
  readonly driver: DriverKind;
  readonly pollMs: number;
  readonly simAutoCloseMs: number;
  readonly s7: S7Config;
  readonly backupDir: string;
  readonly backupKeep: number;
  /** PLC offline this long = one email to every admin (needs SMTP_HOST). */
  readonly alertAfterMs: number;
};

/** DRIVER values of the removed Modbus transport, named in the error. */
const RETIRED_DRIVERS = ["modbus", "modbus-server"];

export const MIN_POLL_MS = 50;

export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`invalid PLC configuration:\n- ${issues.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Reads the PLC variables of the runtime contract from the web's
 * environment. Collects every problem before failing so one restart fixes
 * all of them. Relative paths resolve against `cwd` (apps/web).
 */
export function loadPlcConfig(
  env: Env = process.env,
  cwd: string = process.cwd(),
): PlcConfig {
  const issues: string[] = [];
  const read = new EnvReader(env, issues);

  const dbPath = path.resolve(
    cwd,
    read.text("LOKER_DB_PATH") ?? "../../data/loker.db",
  );
  const driver = readDriver(read, issues);
  const pollMs = read.int("POLL_MS", 200, MIN_POLL_MS, 60_000);
  const simAutoCloseMs = read.int("SIM_AUTO_CLOSE_MS", 5000, 0, 3_600_000);
  const s7 = readS7(read, issues, driver);
  const backupText = read.text("BACKUP_DIR");
  const backupDir = backupText
    ? path.resolve(cwd, backupText)
    : path.join(path.dirname(dbPath), "backups");
  const backupKeep = read.int("BACKUP_KEEP", 14, 1, 3650);
  const alertAfterMs = read.int("ALERT_AFTER_MS", 60_000, 0, 86_400_000);

  if (issues.length > 0) throw new ConfigError(issues);
  return {
    dbPath,
    driver,
    pollMs,
    simAutoCloseMs,
    s7,
    backupDir,
    backupKeep,
    alertAfterMs,
  };
}

function readDriver(read: EnvReader, issues: string[]): DriverKind {
  const raw = read.text("DRIVER");
  if (raw !== null && RETIRED_DRIVERS.includes(raw.toLowerCase())) {
    issues.push(
      `DRIVER=${raw} is no longer supported: the PLC link is Siemens S7 now, use DRIVER=s7 with S7_HOST`,
    );
    return "simulated";
  }
  return read.oneOf("DRIVER", ["simulated", "s7"], "simulated");
}

/** Host names and IPv4/IPv6 literals; no spaces, schemes or ports. */
const HOST_PATTERN = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;

function readS7(
  read: EnvReader,
  issues: string[],
  driver: DriverKind,
): S7Config {
  const host = read.text("S7_HOST");
  const s7: S7Config = {
    host,
    port: read.int("S7_PORT", 102, 1, 65_535),
    rack: read.int("S7_RACK", 0, 0, 7),
    slot: read.int("S7_SLOT", 1, 0, 31),
    db: read.int("S7_DB", 10, 1, 65_535),
    cmdOffset: read.int("S7_CMD_OFFSET", 0, 0, 65_534),
    fbOffset: read.int("S7_FB_OFFSET", 2, 0, 65_534),
    timeoutMs: read.int("S7_TIMEOUT_MS", 2000, 100, 60_000),
  };
  if (host !== null && isIP(host) === 0 && !HOST_PATTERN.test(host)) {
    issues.push(`S7_HOST must be an IP address or host name, got "${host}"`);
  }
  if (Math.abs(s7.cmdOffset - s7.fbOffset) < 2) {
    issues.push(
      `S7_CMD_OFFSET (${s7.cmdOffset}) and S7_FB_OFFSET (${s7.fbOffset}) must be at least 2 bytes apart`,
    );
  }
  if (driver === "s7" && host === null) {
    issues.push("S7_HOST is required when DRIVER=s7");
  }
  return s7;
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
