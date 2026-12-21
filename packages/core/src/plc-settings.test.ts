import { describe, expect, it } from "vitest";
import { getPlcSettings, savePlcSettings } from "./plc-settings.js";
import { freshDb } from "./test-helpers.js";

const NOW = new Date("2026-12-19T10:00:00Z");

describe("plc settings", () => {
  it("starts empty", () => {
    expect(getPlcSettings(freshDb(0))).toEqual({});
  });

  it("saves, overwrites and removes blank values", () => {
    const db = freshDb(0);
    savePlcSettings(db, { DRIVER: "s7", S7_HOST: "10.0.0.5" }, "a", NOW);
    expect(getPlcSettings(db)).toEqual({
      DRIVER: "s7",
      S7_HOST: "10.0.0.5",
    });
    savePlcSettings(db, { DRIVER: "simulated", S7_HOST: "  " }, "a", NOW);
    expect(getPlcSettings(db)).toEqual({ DRIVER: "simulated" });
  });

  it("ignores rows of retired keys and leaves them in place", () => {
    const db = freshDb(0);
    db.prepare(
      "INSERT INTO plc_settings (key, value, updated_at) VALUES ('MODBUS_HOST', '10.0.0.9', ?)",
    ).run(NOW.toISOString());
    expect(getPlcSettings(db)).toEqual({});
    savePlcSettings(db, { DRIVER: "simulated" }, "a", NOW);
    const kept = db
      .prepare("SELECT value FROM plc_settings WHERE key = 'MODBUS_HOST'")
      .get() as { value: string } | undefined;
    expect(kept?.value).toBe("10.0.0.9");
  });

  it("ignores the data block settings and deletes them on the next save", () => {
    const db = freshDb(0);
    const insert = db.prepare(
      "INSERT INTO plc_settings (key, value, updated_at) VALUES (?, ?, ?)",
    );
    for (const key of ["S7_DB", "S7_CMD_OFFSET", "S7_FB_OFFSET"]) {
      insert.run(key, "7", NOW.toISOString());
    }
    expect(getPlcSettings(db)).toEqual({});
    savePlcSettings(db, { S7_STORE_BYTE: "12" }, "a", NOW);
    const keys = db.prepare("SELECT key FROM plc_settings").all() as {
      key: string;
    }[];
    expect(keys.map((k) => k.key)).toEqual(["S7_STORE_BYTE"]);
  });

  it("writes an audit row", () => {
    const db = freshDb(0);
    savePlcSettings(db, { DRIVER: "simulated" }, "admin-1", NOW);
    const audit = db.prepare("SELECT actor, action FROM audit_log").all() as {
      actor: string;
      action: string;
    }[];
    expect(audit).toEqual([{ actor: "admin-1", action: "plc_settings_save" }]);
  });
});
