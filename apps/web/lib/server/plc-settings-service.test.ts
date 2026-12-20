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
      { DRIVER: "s7", S7_HOST: "192.168.20.20", S7_DB: "12" },
      NOW,
    );
    expect(state.status).toBe("ok");
    const config = effectivePlcConfig(db);
    expect(config.driver).toBe("s7");
    expect(config.s7.db).toBe(12);
    expect(connectionFormValues(config)).toEqual({
      DRIVER: "s7",
      S7_HOST: "192.168.20.20",
      S7_PORT: "102",
      S7_RACK: "0",
      S7_SLOT: "1",
      S7_DB: "12",
      S7_CMD_OFFSET: "0",
      S7_FB_OFFSET: "2",
      S7_TIMEOUT_MS: "2000",
      POLL_MS: "200",
    });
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
