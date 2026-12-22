import type { Database } from "@loker/core";
import { S7Driver, type S7DriverOptions, type S7Link } from "@loker/drivers";
import type { Mailer } from "@loker/mailer";
import { createPlcAlerter } from "./alerts.js";
import { startBackupScheduler } from "./backup.js";
import type { PlcConfig } from "./config.js";
import { createDriverManager } from "./drivers.js";
import { createLogger, describeError, type Logger } from "./logger.js";
import { createPlcLoop, describeIdentity } from "./loop.js";
import { NodeS7Link } from "./s7-client.js";

/** Test hooks for the S7 driver's timing; production uses the defaults. */
export type S7Tuning = Pick<S7DriverOptions, "onlineMs"> & {
  readonly minBackoffMs?: number;
  readonly maxBackoffMs?: number;
};

export type PlcRuntimeOptions = {
  /** The web's connection; the runtime never closes it. */
  readonly db: Database;
  readonly config: PlcConfig;
  /** The web's mailer, for the PLC offline alert. null or absent = no email. */
  readonly mailer?: Mailer | null;
  readonly log?: Logger;
  readonly now?: () => Date;
  /** Tests replace the nodes7 link. Called only for DRIVER=s7. */
  readonly createLink?: (config: PlcConfig) => S7Link;
  readonly s7Tuning?: S7Tuning;
};

export type PlcRuntime = {
  /** "host:port" of the PLC this runtime connects to, or null (simulator). */
  readonly plcAddress: string | null;
  /** Stops the loop and the backups, then the S7 link (command bits cleared once more). */
  stop(): Promise<void>;
};

/** DRIVER=s7 connects out to the PLC; nothing in the runtime listens. */
export function plcAddressOf(
  config: Pick<PlcConfig, "driver" | "s7">,
): string | null {
  if (config.driver !== "s7") return null;
  return `${config.s7.host ?? "?"}:${config.s7.port}`;
}

function createS7Driver(
  options: PlcRuntimeOptions,
  log: Logger,
  onDoorChange: () => void,
): S7Driver | null {
  const { config } = options;
  if (config.driver !== "s7") return null;
  const {
    host,
    port,
    rack,
    slot,
    timeoutMs,
    storeByte,
    takeByte,
    doorByte,
    occupiedByte,
    pulseMs,
    doorDebounceMs,
    doorOpenLevel,
    extra,
  } = config.s7;
  const link =
    options.createLink?.(config) ??
    new NodeS7Link({ host: host ?? "", port, rack, slot, timeoutMs });
  return new S7Driver({
    link,
    storeByte,
    takeByte,
    doorByte,
    occupiedByte,
    pulseMs,
    doorDebounceMs,
    doorOpenLevel,
    onDoorChange,
    ...(extra
      ? {
          extraSignals: extra.signals,
          heartbeatTimeoutMs: extra.heartbeatTimeoutS * 1000,
          doneTimeoutMs: extra.doneTimeoutMs,
        }
      : {}),
    pollMs: config.pollMs,
    log,
    ...options.s7Tuning,
  });
}

/**
 * Starts the PLC side of loker-nx inside the calling process: the command
 * loop, the driver (S7 polling for DRIVER=s7), the PLC offline alert and
 * the nightly backup. Resolves after the first tick.
 */
export async function startPlcRuntime(
  options: PlcRuntimeOptions,
): Promise<PlcRuntime> {
  const { db, config } = options;
  const log = options.log ?? createLogger();
  const now = options.now ?? (() => new Date());
  const identity = describeIdentity(config);

  log.info("PLC runtime starting", {
    driver: config.driver,
    endpoint: identity.endpoint,
    pollMs: config.pollMs,
  });

  let stopped: Promise<void> | null = null;
  // An accepted door change runs a loop tick at once instead of waiting for
  // the loop's own timer: that is up to one poll less on the way to the UI.
  let wake: (() => void) | null = null;
  const s7 = createS7Driver(options, log, () => wake?.());
  const drivers = createDriverManager({
    db,
    config,
    now,
    log,
    ...(s7 ? { s7 } : {}),
  });
  if (s7) {
    // The locker map is loaded before the first exchange reads the doors.
    try {
      await drivers.getDriver();
    } catch (error) {
      log.warn("cannot load the locker map before connecting", {
        error: describeError(error),
      });
    }
    // The loop's first tick then sees the PLC as it is, not "no exchange yet".
    await s7.start();
  }

  const mailer = options.mailer ?? null;
  const alerter = mailer
    ? createPlcAlerter({
        db,
        mailer,
        now,
        log,
        endpoint: identity.endpoint,
        afterMs: config.alertAfterMs,
      })
    : null;
  log.info(mailer ? "PLC alert email on" : "PLC alert email off");

  const loop = createPlcLoop({
    db,
    getDriver: drivers.getDriver,
    getRawIo: drivers.getRawIo,
    lockersLoaded: drivers.lockersLoaded,
    identity,
    ...(s7 ? { lastExchange: () => isoOrNull(s7.lastExchangeAt()) } : {}),
    ...(s7 && config.s7.extra
      ? { extraFeedback: () => s7.extraFeedback() }
      : {}),
    ...(alerter ? { onPlcState: alerter.observe } : {}),
    now,
    log,
    pollMs: config.pollMs,
  });
  wake = () => {
    if (!stopped) {
      loop.tick().catch((error: unknown) =>
        log.error("tick after a door change failed", {
          error: describeError(error),
        }),
      );
    }
  };
  const backups = startBackupScheduler({
    db,
    dir: config.backupDir,
    keep: config.backupKeep,
    now,
    log,
  });

  const stop = (): Promise<void> => {
    stopped ??= (async () => {
      backups.stop();
      await loop.stop();
      drivers.close();
      await s7?.stop();
      await loop.drain();
      log.info("PLC runtime stopped");
    })();
    return stopped;
  };

  try {
    await loop.start();
  } catch (error) {
    log.error("PLC loop failed to start", { error: describeError(error) });
    await stop();
    throw error;
  }
  return { plcAddress: plcAddressOf(config), stop };
}

function isoOrNull(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}
