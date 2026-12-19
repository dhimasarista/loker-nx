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
      { DRIVER: "modbus-server" },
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
      { DRIVER: "modbus", MODBUS_TRANSPORT: "tcp", MODBUS_HOST: "" },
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
      { DRIVER: "modbus-server", MODBUS_SERVER_PORT: "1502" },
      NOW,
    );
    expect(state.status).toBe("ok");
    const config = effectivePlcConfig(db);
    expect(config.driver).toBe("modbus-server");
    expect(config.modbusServer.port).toBe(1502);
    expect(connectionFormValues(config).MODBUS_SERVER_PORT).toBe("1502");
  });
});
