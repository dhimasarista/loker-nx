import { ModbusServerDriver } from "@loker/drivers";
import { createMailer } from "@loker/mailer";
import { createPlcAlerter } from "./alerts.js";
import { startBackupScheduler } from "./backup.js";
import { createDriverManager } from "./drivers.js";
import { createGateway, describeIdentity } from "./gateway.js";
import { describeError } from "./logger.js";
import { ModbusSerialClient } from "./modbus-client.js";
import { startModbusServer } from "./modbus-server.js";
import { createPlcAccess } from "./plc-access.js";
import { openRuntime } from "./runtime.js";

const { config, db, log } = openRuntime();
const now = () => new Date();

log.info("gateway starting", {
  db: config.dbPath,
  driver: config.driver,
  pollMs: config.pollMs,
});

const modbusServer =
  config.driver === "modbus-server"
    ? new ModbusServerDriver({
        doorOffset: config.modbusServer.doorOffset,
        ledOffset: config.modbusServer.ledOffset,
        onlineMs: config.modbusServer.onlineMs,
      })
    : null;
// Before the loop starts, so a bind error is the first "last error" shown.
const serverHost = modbusServer
  ? await startModbusServer({
      config: config.modbusServer,
      unitId: config.modbus.unitId,
      driver: modbusServer,
      log,
      access: createPlcAccess({ db, now, log }),
    })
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
const identity = describeIdentity(config);
const mailer = config.mail ? createMailer(config.mail) : null;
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
log.info(mailer ? "alert emails on" : "alert emails off (SMTP_HOST unset)");

const gateway = createGateway({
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

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info("shutting down", { signal });
  try {
    backups.stop();
    await gateway.stop();
    drivers.close();
    await gateway.drain();
    await serverHost?.close();
    mailer?.close();
    db.close();
  } catch (error) {
    log.error("shutdown failed", { error: describeError(error) });
    process.exitCode = 1;
  }
  process.exit();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

gateway.start().catch((error: unknown) => {
  log.error("gateway failed to start", { error: describeError(error) });
  process.exit(1);
});
