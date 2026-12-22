import { getPlcSettings } from "@loker/core";
import { describe, expect, it } from "vitest";
import { useMemoryDb } from "@/test/helpers";
import {
  adminSavePlcSettings,
  connectionFormValues,
  effectivePlcConfig,
} from "./plc-settings-service";

const NOW = new Date("2026-12-19T10:00:00Z");
const ADMIN = { id: "admin-1", role: "admin" } as const;

describe("adminSavePlcSettings", () => {
  it("refuses a non-admin", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      { id: "u", role: "user" },
      { DRIVER: "s7", S7_HOST: "192.168.20.20" },
      NOW,
    );
    expect(state.status).toBe("error");
    expect(getPlcSettings(db)).toEqual({});
  });

  it("rejects values the runtime would not start with, saving nothing", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      { DRIVER: "s7", S7_HOST: "" },
      NOW,
    );
    expect(state.status).toBe("error");
    expect(getPlcSettings(db)).toEqual({});
  });

  it("saves valid values and the runtime config picks them up", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      { DRIVER: "s7", S7_HOST: "192.168.20.20", S7_STORE_BYTE: "12" },
      NOW,
    );
    expect(state.status).toBe("ok");
    const config = effectivePlcConfig(db);
    expect(config.driver).toBe("s7");
    expect(config.s7.storeByte).toBe(12);
    expect(connectionFormValues(config)).toEqual({
      DRIVER: "s7",
      S7_HOST: "192.168.20.20",
      S7_PORT: "102",
      S7_RACK: "0",
      S7_SLOT: "1",
      S7_STORE_BYTE: "12",
      S7_TAKE_BYTE: "11",
      S7_DOOR_BYTE: "20",
      S7_OCCUPIED_BYTE: "21",
      S7_PULSE_MS: "500",
      S7_DOOR_DEBOUNCE_MS: "500",
      S7_TIMEOUT_MS: "2000",
      POLL_MS: "200",
    });
  });

  it("rejects Merker bytes that are not distinct, saving nothing", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      { DRIVER: "s7", S7_HOST: "192.168.20.20", S7_TAKE_BYTE: "10" },
      NOW,
    );
    expect(state.status).toBe("error");
    expect(state.status === "error" ? state.message : "").toMatch(
      /Merker bytes must be different/,
    );
    expect(getPlcSettings(db)).toEqual({});
  });

  it("rejects an out of range pulse", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      { DRIVER: "s7", S7_HOST: "192.168.20.20", S7_PULSE_MS: "5" },
      NOW,
    );
    expect(state.status).toBe("error");
  });

  it("rejects a door debounce out of range", () => {
    const db = useMemoryDb();
    for (const value of ["-1", "5001", "x"]) {
      const state = adminSavePlcSettings(
        db,
        ADMIN,
        {
          DRIVER: "s7",
          S7_HOST: "192.168.20.20",
          S7_DOOR_DEBOUNCE_MS: value,
        },
        NOW,
      );
      expect(state.status).toBe("error");
    }
    expect(getPlcSettings(db)).toEqual({});
  });

  it("saves a door debounce of 0 (off) and reads it back, DB over env", () => {
    const db = useMemoryDb();
    expect(
      adminSavePlcSettings(
        db,
        ADMIN,
        { DRIVER: "s7", S7_HOST: "192.168.20.20", S7_DOOR_DEBOUNCE_MS: "0" },
        NOW,
      ).status,
    ).toBe("ok");
    expect(effectivePlcConfig(db).s7.doorDebounceMs).toBe(0);
  });

  it("saves the door open level, rejects a bad one, and a form save without it keeps it", () => {
    const db = useMemoryDb();
    const base = { DRIVER: "s7", S7_HOST: "192.168.20.20" } as const;
    expect(effectivePlcConfig(db).s7.doorOpenLevel).toBe(0);
    expect(
      adminSavePlcSettings(db, ADMIN, { ...base, S7_DOOR_OPEN_LEVEL: "2" }, NOW)
        .status,
    ).toBe("error");
    expect(
      adminSavePlcSettings(db, ADMIN, { ...base, S7_DOOR_OPEN_LEVEL: "1" }, NOW)
        .status,
    ).toBe("ok");
    expect(effectivePlcConfig(db).s7.doorOpenLevel).toBe(1);
    // The Sistem form has no such field: saving it leaves the value alone.
    expect(
      adminSavePlcSettings(db, ADMIN, { ...base, S7_PORT: "102" }, NOW).status,
    ).toBe("ok");
    expect(effectivePlcConfig(db).s7.doorOpenLevel).toBe(1);
  });

  it("starts with data block settings left in the database and drops them on save", () => {
    const db = useMemoryDb();
    const insert = db.prepare(
      "INSERT INTO plc_settings (key, value, updated_at) VALUES (?, ?, ?)",
    );
    insert.run("DRIVER", "s7", NOW.toISOString());
    insert.run("S7_HOST", "192.168.20.20", NOW.toISOString());
    insert.run("S7_DB", "garbage", NOW.toISOString());
    insert.run("S7_CMD_OFFSET", "-5", NOW.toISOString());
    insert.run("S7_FB_OFFSET", "99999", NOW.toISOString());
    const config = effectivePlcConfig(db);
    expect(config.driver).toBe("s7");
    expect(config.s7).toMatchObject({ storeByte: 10, pulseMs: 500 });
    expect(
      adminSavePlcSettings(
        db,
        ADMIN,
        { DRIVER: "s7", S7_HOST: "192.168.20.20" },
        NOW,
      ).status,
    ).toBe("ok");
    const keys = db
      .prepare("SELECT key FROM plc_settings ORDER BY key")
      .all() as { key: string }[];
    expect(keys.map((k) => k.key)).toEqual(["DRIVER", "S7_HOST"]);
  });

  it("names a retired Modbus driver value in the error", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      { DRIVER: "modbus-server" },
      NOW,
    );
    expect(state).toMatchObject({ status: "error" });
    expect(JSON.stringify(state)).toMatch(/no longer supported/);
  });
});
