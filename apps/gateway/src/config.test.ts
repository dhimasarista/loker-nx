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
      modbusServer: {
        host: "0.0.0.0",
        port: 502,
        doorOffset: 1000,
        ledOffset: 2000,
        onlineMs: 10_000,
        unitAny: false,
        allow: [],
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
      modbusServer: {
        host: "0.0.0.0",
        port: 502,
        doorOffset: 1000,
        ledOffset: 2000,
        onlineMs: 10_000,
        unitAny: false,
        allow: [],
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
      'DRIVER must be one of simulated, modbus, modbus-server, got "plc"',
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

  it("reads the Modbus server settings", () => {
    const config = loadConfig(
      {
        DRIVER: "modbus-server",
        MODBUS_SERVER_HOST: "192.168.20.1",
        MODBUS_SERVER_PORT: "1502",
        MODBUS_SERVER_DOOR_OFFSET: "2000",
        MODBUS_SERVER_LED_OFFSET: "3000",
        MODBUS_SERVER_ONLINE_MS: "5000",
        MODBUS_SERVER_UNIT_ANY: "TRUE",
        MODBUS_SERVER_ALLOW: " 192.168.20.5, ,10.0.0.7 ",
        MODBUS_UNIT_ID: "3",
      },
      cwd,
    );
    expect(config.driver).toBe("modbus-server");
    expect(config.modbus.unitId).toBe(3);
    expect(config.modbusServer).toEqual({
      host: "192.168.20.1",
      port: 1502,
      doorOffset: 2000,
      ledOffset: 3000,
      onlineMs: 5000,
      unitAny: true,
      allow: ["192.168.20.5", "10.0.0.7"],
    });
  });

  it("turns the LED coils off with offset 0 and checks the LED settings", () => {
    expect(
      loadConfig({ MODBUS_SERVER_LED_OFFSET: "0" }, cwd).modbusServer.ledOffset,
    ).toBeNull();
    expect(() =>
      loadConfig({ MODBUS_SERVER_DOOR_OFFSET: "2000" }, cwd),
    ).toThrow(/MODBUS_SERVER_LED_OFFSET must differ/);
    expect(
      loadConfig(
        { MODBUS_SERVER_DOOR_OFFSET: "0", MODBUS_SERVER_LED_OFFSET: "0" },
        cwd,
      ).modbusServer,
    ).toMatchObject({ doorOffset: 0, ledOffset: null });
  });

  it("reads MODBUS_SERVER_UNIT_ANY as a boolean", () => {
    expect(
      loadConfig({ MODBUS_SERVER_UNIT_ANY: "1" }, cwd).modbusServer.unitAny,
    ).toBe(true);
    expect(
      loadConfig({ MODBUS_SERVER_UNIT_ANY: "no" }, cwd).modbusServer.unitAny,
    ).toBe(false);
    expect(() => loadConfig({ MODBUS_SERVER_UNIT_ANY: "sure" }, cwd)).toThrow(
      /MODBUS_SERVER_UNIT_ANY must be true or false, got "sure"/,
    );
  });

  it("needs no MODBUS_HOST in server mode and rejects bad allow entries", () => {
    expect(loadConfig({ DRIVER: "modbus-server" }, cwd).driver).toBe(
      "modbus-server",
    );
    expect(() =>
      loadConfig(
        { DRIVER: "modbus-server", MODBUS_SERVER_ALLOW: "10.0.0.1,plc.local" },
        cwd,
      ),
    ).toThrow(
      /MODBUS_SERVER_ALLOW entries must be IP addresses, got "plc.local"/,
    );
    expect(() => loadConfig({ MODBUS_SERVER_ONLINE_MS: "0" }, cwd)).toThrow(
      /MODBUS_SERVER_ONLINE_MS/,
    );
  });
});
