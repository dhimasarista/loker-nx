import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadPlcConfig } from "./config.js";

const cwd = path.resolve("/srv/loker/apps/web");

describe("loadPlcConfig", () => {
  it("applies the contract defaults", () => {
    const config = loadPlcConfig({}, cwd);
    const dbPath = path.resolve(cwd, "../../data/loker.db");
    expect(config).toEqual({
      dbPath,
      driver: "simulated",
      pollMs: 200,
      simAutoCloseMs: 5000,
      s7: {
        host: null,
        port: 102,
        rack: 0,
        slot: 1,
        storeByte: 10,
        takeByte: 11,
        doorByte: 20,
        occupiedByte: 21,
        pulseMs: 500,
        doorDebounceMs: 500,
        doorOpenLevel: 0,
        timeoutMs: 2000,
      },
      backupDir: path.join(path.dirname(dbPath), "backups"),
      backupKeep: 14,
      alertAfterMs: 60_000,
    });
  });

  it("reads the alert delay and ignores SMTP settings (the web owns mail)", () => {
    const config = loadPlcConfig(
      { SMTP_HOST: "localhost", SMTP_PORT: "0", ALERT_AFTER_MS: "0" },
      cwd,
    );
    expect(config.alertAfterMs).toBe(0);
  });

  it("reads every variable", () => {
    const config = loadPlcConfig(
      {
        LOKER_DB_PATH: "db/x.db",
        DRIVER: "S7",
        POLL_MS: "100",
        SIM_AUTO_CLOSE_MS: "0",
        S7_HOST: " 192.168.20.5 ",
        S7_PORT: "1102",
        S7_RACK: "1",
        S7_SLOT: "2",
        S7_STORE_BYTE: "30",
        S7_TAKE_BYTE: "31",
        S7_DOOR_BYTE: "40",
        S7_OCCUPIED_BYTE: "41",
        S7_PULSE_MS: "750",
        S7_DOOR_DEBOUNCE_MS: "0",
        S7_DOOR_OPEN_LEVEL: "1",
        S7_TIMEOUT_MS: "500",
        BACKUP_DIR: "bk",
        BACKUP_KEEP: "3",
      },
      cwd,
    );
    expect(config).toEqual({
      dbPath: path.resolve(cwd, "db/x.db"),
      driver: "s7",
      pollMs: 100,
      simAutoCloseMs: 0,
      s7: {
        host: "192.168.20.5",
        port: 1102,
        rack: 1,
        slot: 2,
        storeByte: 30,
        takeByte: 31,
        doorByte: 40,
        occupiedByte: 41,
        pulseMs: 750,
        doorDebounceMs: 0,
        doorOpenLevel: 1,
        timeoutMs: 500,
      },
      backupDir: path.resolve(cwd, "bk"),
      backupKeep: 3,
      alertAfterMs: 60_000,
    });
  });

  it("collects every problem in one error", () => {
    let caught: unknown;
    try {
      loadPlcConfig(
        {
          DRIVER: "plc",
          POLL_MS: "10",
          S7_PORT: "abc",
          BACKUP_KEEP: "1.5",
        },
        cwd,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    expect((caught as ConfigError).issues).toEqual([
      'DRIVER must be one of simulated, s7, got "plc"',
      'POLL_MS must be an integer from 50 to 60000, got "10"',
      'S7_PORT must be an integer from 1 to 65535, got "abc"',
      'BACKUP_KEEP must be an integer from 1 to 3650, got "1.5"',
    ]);
  });

  it("requires S7_HOST for DRIVER=s7 and accepts an IP or a host name", () => {
    expect(() => loadPlcConfig({ DRIVER: "s7" }, cwd)).toThrow(
      /S7_HOST is required when DRIVER=s7/,
    );
    expect(
      loadPlcConfig({ DRIVER: "s7", S7_HOST: "plc-1.local" }, cwd).s7.host,
    ).toBe("plc-1.local");
    expect(
      loadPlcConfig({ DRIVER: "s7", S7_HOST: "fe80::1" }, cwd).s7.host,
    ).toBe("fe80::1");
    expect(() =>
      loadPlcConfig({ DRIVER: "s7", S7_HOST: "http://10.0.0.5:102" }, cwd),
    ).toThrow(/S7_HOST must be an IP address or host name/);
  });

  it("bounds rack, slot, Merker bytes, pulse and timeout", () => {
    for (const [name, value] of [
      ["S7_RACK", "8"],
      ["S7_SLOT", "32"],
      ["S7_STORE_BYTE", "-1"],
      ["S7_TAKE_BYTE", "70000"],
      ["S7_DOOR_BYTE", "x"],
      ["S7_OCCUPIED_BYTE", "1.5"],
      ["S7_PULSE_MS", "10"],
      ["S7_PULSE_MS", "20000"],
      ["S7_DOOR_DEBOUNCE_MS", "-1"],
      ["S7_DOOR_DEBOUNCE_MS", "5001"],
      ["S7_DOOR_DEBOUNCE_MS", "0.5"],
      ["S7_DOOR_OPEN_LEVEL", "2"],
      ["S7_DOOR_OPEN_LEVEL", "x"],
      ["S7_TIMEOUT_MS", "50"],
    ] as const) {
      expect(() => loadPlcConfig({ [name]: value }, cwd)).toThrow(
        new RegExp(name),
      );
    }
  });

  it("refuses Merker bytes that are not distinct", () => {
    expect(() => loadPlcConfig({ S7_STORE_BYTE: "11" }, cwd)).toThrow(
      /four Merker bytes must be different/,
    );
    expect(() => loadPlcConfig({ S7_DOOR_BYTE: "21" }, cwd)).toThrow(
      /S7_DOOR_BYTE=21, S7_OCCUPIED_BYTE=21/,
    );
    expect(
      loadPlcConfig({ S7_STORE_BYTE: "11", S7_TAKE_BYTE: "10" }, cwd).s7,
    ).toMatchObject({ storeByte: 11, takeByte: 10 });
  });

  it("ignores the retired data block variables instead of failing", () => {
    const config = loadPlcConfig(
      { S7_DB: "12", S7_CMD_OFFSET: "banana", S7_FB_OFFSET: "-4" },
      cwd,
    );
    expect(config.s7).toMatchObject({
      storeByte: 10,
      pulseMs: 500,
      doorDebounceMs: 500,
    });
  });

  it("names the retired Modbus drivers in the error", () => {
    for (const driver of ["modbus", "Modbus-Server"]) {
      expect(() => loadPlcConfig({ DRIVER: driver }, cwd)).toThrow(
        new RegExp(`DRIVER=${driver} is no longer supported.*DRIVER=s7`),
      );
    }
  });

  it("ignores retired MODBUS_* variables left in an old .env", () => {
    const config = loadPlcConfig(
      { MODBUS_HOST: "10.0.0.5", MODBUS_SERVER_PORT: "nonsense" },
      cwd,
    );
    expect(config.driver).toBe("simulated");
    expect(config).not.toHaveProperty("modbus");
  });
});
