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
        db: 10,
        cmdOffset: 0,
        fbOffset: 2,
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
        S7_DB: "20",
        S7_CMD_OFFSET: "10",
        S7_FB_OFFSET: "12",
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
        db: 20,
        cmdOffset: 10,
        fbOffset: 12,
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

  it("bounds rack, slot, data block, offsets and timeout", () => {
    for (const [name, value] of [
      ["S7_RACK", "8"],
      ["S7_SLOT", "32"],
      ["S7_DB", "0"],
      ["S7_CMD_OFFSET", "-1"],
      ["S7_FB_OFFSET", "70000"],
      ["S7_TIMEOUT_MS", "50"],
    ] as const) {
      expect(() => loadPlcConfig({ [name]: value }, cwd)).toThrow(
        new RegExp(name),
      );
    }
  });

  it("refuses Cmd and Fb words that overlap", () => {
    expect(() =>
      loadPlcConfig({ S7_CMD_OFFSET: "4", S7_FB_OFFSET: "5" }, cwd),
    ).toThrow(/at least 2 bytes apart/);
    expect(
      loadPlcConfig({ S7_CMD_OFFSET: "4", S7_FB_OFFSET: "0" }, cwd).s7,
    ).toMatchObject({ cmdOffset: 4, fbOffset: 0 });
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
