import type { Database } from "@loker/core";
import { ModbusServerDriver } from "@loker/drivers";
import type { Mailer } from "@loker/mailer";
import { createPlcAlerter } from "./alerts.js";
import { startBackupScheduler } from "./backup.js";
import type { PlcConfig } from "./config.js";
import { createDriverManager } from "./drivers.js";
import { createLogger, describeError, type Logger } from "./logger.js";
import { createPlcLoop, describeIdentity } from "./loop.js";
import { ModbusSerialClient } from "./modbus-client.js";
import { startModbusServer } from "./modbus-server.js";
import { createPlcAccess } from "./plc-access.js";

export type PlcRuntimeOptions = {
  /** The web's connection; the runtime never closes it. */
  readonly db: Database;
  readonly config: PlcConfig;
  /** The web's mailer, for the PLC offline alert. null or absent = no email. */
  readonly mailer?: Mailer | null;
  readonly log?: Logger;
  readonly now?: () => Date;
  /** Tests replace the Modbus TCP server. Called only for DRIVER=modbus-server. */
  readonly listen?: typeof startModbusServer;
};

export type PlcRuntime = {
  /** "host:port" the Modbus TCP server binds, or null: no listener at all. */
  readonly listenAddress: string | null;
  /** Stops the loop and the backups, closes the driver and the listener. */
  stop(): Promise<void>;
};

/**
 * Only DRIVER=modbus-server opens a TCP port. The simulator and the master
 * driver (we poll the PLC) never listen, whatever MODBUS_SERVER_* says.
 */
export function listenAddressOf(
  config: Pick<PlcConfig, "driver" | "modbusServer">,
): string | null {
  if (config.driver !== "modbus-server") return null;
  return `${config.modbusServer.host}:${config.modbusServer.port}`;
}

/**
 * Starts the PLC side of loker-nx inside the calling process: the command
 * loop, the driver, the Modbus TCP server (modbus-server only), the PLC
 * offline alert and the nightly backup. Resolves after the first tick.
 */
export async function startPlcRuntime(
  options: PlcRuntimeOptions,
): Promise<PlcRuntime> {
  const { db, config } = options;
  const log = options.log ?? createLogger();
  const now = options.now ?? (() => new Date());
  const listenAddress = listenAddressOf(config);
  const identity = describeIdentity(config);

  log.info("PLC runtime starting", {
    driver: config.driver,
    endpoint: identity.endpoint,
    listen: listenAddress ?? "none",
    pollMs: config.pollMs,
  });

  const modbusServer =
    config.driver === "modbus-server"
      ? new ModbusServerDriver({ onlineMs: config.modbusServer.onlineMs })
      : null;
  const drivers = createDriverManager({
    db,
    config,
    now,
    log,
    ...(config.driver === "modbus"
      ? { modbusClient: new ModbusSerialClient({ config: config.modbus, log }) }
      : {}),
    ...(modbusServer ? { modbusServer } : {}),
  });
  if (modbusServer) {
    // CMD starts with every OPEN_REQ at 0 and IN_USE from the assignments.
    try {
      await drivers.getDriver();
      drivers.refreshIndicators();
    } catch (error) {
      log.warn("cannot load lockers in use before listening", {
        error: describeError(error),
      });
    }
  }
  // Before the loop starts, so a bind error is the first "last error" shown.
  const serverHost = modbusServer
    ? await (options.listen ?? startModbusServer)({
        config: config.modbusServer,
        unitId: config.modbus.unitId,
        driver: modbusServer,
        log,
        access: createPlcAccess({ db, now, log }),
      })
    : null;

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
    refreshIndicators: drivers.refreshIndicators,
    identity,
    ...(modbusServer ? { lastClient: () => modbusServer.lastClient() } : {}),
    ...(alerter ? { onPlcState: alerter.observe } : {}),
    now,
    log,
    pollMs: config.pollMs,
  });
  const backups = startBackupScheduler({
    db,
    dir: config.backupDir,
    keep: config.backupKeep,
    now,
    log,
  });

  let stopped: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    stopped ??= (async () => {
      backups.stop();
      await loop.stop();
      drivers.close();
      await loop.drain();
      await serverHost?.close();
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
  return { listenAddress, stop };
}
