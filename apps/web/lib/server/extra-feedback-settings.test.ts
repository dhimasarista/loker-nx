import { getPlcSettings } from "@loker/core";
import { describe, expect, it } from "vitest";
import { useMemoryDb } from "@/test/helpers";
import {
  adminSavePlcSettings,
  connectionFormValues,
  effectivePlcConfig,
} from "./plc-settings-service";

const NOW = new Date("2026-12-21T10:00:00Z");
const ADMIN = { id: "admin-1", role: "admin" } as const;

const SIGNALS = JSON.stringify([
  {
    key: "pump",
    label: "Pump",
    address: "M22.0",
    scope: "global",
    kind: "fault",
    activeHigh: true,
  },
]);

describe("extra feedback settings on the Sistem page", () => {
  it("saves the signals and timeouts, and the form shows them again", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      {
        DRIVER: "s7",
        S7_HOST: "192.168.20.20",
        S7_EXTRA_SIGNALS: SIGNALS,
        S7_HEARTBEAT_TIMEOUT_S: "8",
        S7_DONE_TIMEOUT_MS: "1500",
      },
      NOW,
    );
    expect(state.status).toBe("ok");
    expect(getPlcSettings(db).S7_EXTRA_SIGNALS).toBe(SIGNALS);
    const config = effectivePlcConfig(db);
    expect(config.s7.extra).toMatchObject({
      heartbeatTimeoutS: 8,
      doneTimeoutMs: 1500,
    });
    const form = connectionFormValues(config);
    expect(JSON.parse(form.S7_EXTRA_SIGNALS ?? "[]")).toEqual(
      JSON.parse(SIGNALS),
    );
    expect(form.S7_HEARTBEAT_TIMEOUT_S).toBe("8");
    expect(form.S7_DONE_TIMEOUT_MS).toBe("1500");
  });

  it("rejects an invalid list and saves nothing", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      ADMIN,
      {
        DRIVER: "s7",
        S7_HOST: "192.168.20.20",
        S7_EXTRA_SIGNALS: JSON.stringify([
          { key: "x", label: "X", address: "M10.0", kind: "info" },
        ]),
      },
      NOW,
    );
    expect(state.status).toBe("error");
    expect(getPlcSettings(db)).toEqual({});
  });

  it("removing every signal turns the feature off", () => {
    const db = useMemoryDb();
    adminSavePlcSettings(
      db,
      ADMIN,
      { S7_EXTRA_SIGNALS: SIGNALS, DRIVER: "simulated" },
      NOW,
    );
    adminSavePlcSettings(
      db,
      ADMIN,
      { S7_EXTRA_SIGNALS: "", DRIVER: "simulated" },
      NOW,
    );
    expect(effectivePlcConfig(db).s7.extra).toBeUndefined();
    expect(connectionFormValues(effectivePlcConfig(db))).not.toHaveProperty(
      "S7_EXTRA_SIGNALS",
    );
  });

  it("refuses non admins", () => {
    const db = useMemoryDb();
    const state = adminSavePlcSettings(
      db,
      { id: "u", role: "user" },
      { S7_EXTRA_SIGNALS: SIGNALS },
      NOW,
    );
    expect(state.status).toBe("error");
  });
});
