import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.js";

const cwd = path.resolve("/srv/loker/apps/gateway");

describe("loadConfig", () => {
  it("applies the contract defaults", () => {
    const config = loadConfig({}, cwd);
    const dbPath = path.resolve(cwd, "../../data/loker.db");
    expect(config).toEqual({
      dbPath,
      driver: "simulated",
      pollMs: 200,
      simAutoCloseMs: 5000,
      modbus: {
        transport: "tcp",
        host: null,
        port: 502,
        serialPath: null,
        baud: 9600,
        unitId: 1,
        timeoutMs: 1000,
      },
      backupDir: path.join(path.dirname(dbPath), "backups"),
      backupKeep: 14,
      mail: null,
      alertAfterMs: 60_000,
    });
  });

  it("reads SMTP settings and the alert delay", () => {
    const config = loadConfig(
      { SMTP_HOST: "localhost", SMTP_PORT: "2525", ALERT_AFTER_MS: "0" },
      cwd,
    );
    expect(config.mail).toMatchObject({ host: "localhost", port: 2525 });
    expect(config.alertAfterMs).toBe(0);
  });

  it("reports SMTP problems with the other issues", () => {
    expect(() =>
      loadConfig({ SMTP_HOST: "x", SMTP_PORT: "0", POLL_MS: "1" }, cwd),
    ).toThrow(ConfigError);
    try {
      loadConfig({ SMTP_HOST: "x", SMTP_PORT: "0", POLL_MS: "1" }, cwd);
    } catch (error) {
      expect((error as ConfigError).issues).toHaveLength(2);
    }
  });

  it("reads every variable", () => {
    const config = loadConfig(
      {
        LOKER_DB_PATH: "db/x.db",
        DRIVER: "MODBUS",
        POLL_MS: "100",
        SIM_AUTO_CLOSE_MS: "0",
        MODBUS_TRANSPORT: "rtu",
        MODBUS_HOST: " ",
        MODBUS_PORT: "1502",
        MODBUS_SERIAL_PATH: "COM3",
        MODBUS_BAUD: "19200",
        MODBUS_UNIT_ID: "7",
        MODBUS_TIMEOUT_MS: "500",
        BACKUP_DIR: "bk",
        BACKUP_KEEP: "3",
      },
      cwd,
    );
    expect(config).toEqual({
      dbPath: path.resolve(cwd, "db/x.db"),
      driver: "modbus",
      pollMs: 100,
      simAutoCloseMs: 0,
      modbus: {
        transport: "rtu",
        host: null,
        port: 1502,
        serialPath: "COM3",
        baud: 19200,
        unitId: 7,
        timeoutMs: 500,
      },
      backupDir: path.resolve(cwd, "bk"),
      backupKeep: 3,
      mail: null,
      alertAfterMs: 60_000,
    });
  });

  it("collects every problem in one error", () => {
    let caught: unknown;
    try {
      loadConfig(
        {
          DRIVER: "plc",
          POLL_MS: "10",
          MODBUS_PORT: "abc",
          BACKUP_KEEP: "1.5",
        },
        cwd,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    expect((caught as ConfigError).issues).toEqual([
      'DRIVER must be one of simulated, modbus, got "plc"',
      'POLL_MS must be an integer from 50 to 60000, got "10"',
      'MODBUS_PORT must be an integer from 1 to 65535, got "abc"',
      'BACKUP_KEEP must be an integer from 1 to 3650, got "1.5"',
    ]);
  });

  it("requires the address of the chosen Modbus transport", () => {
    expect(() => loadConfig({ DRIVER: "modbus" }, cwd)).toThrow(
      /MODBUS_HOST is required/,
    );
    expect(() =>
      loadConfig({ DRIVER: "modbus", MODBUS_TRANSPORT: "rtu" }, cwd),
    ).toThrow(/MODBUS_SERIAL_PATH is required/);
    const config = loadConfig(
      { DRIVER: "modbus", MODBUS_HOST: "10.0.0.5" },
      cwd,
    );
    expect(config.modbus.host).toBe("10.0.0.5");
  });
});
