import { describe, expect, it } from "vitest";
import {
  DRIVER_HINTS,
  S7_FIELDS,
  isDriver,
  visibleConnectionFields,
} from "./connection-fields";

describe("visibleConnectionFields", () => {
  it("shows only mode and interval for the simulator", () => {
    expect([...visibleConnectionFields("simulated")].sort()).toEqual([
      "DRIVER",
      "POLL_MS",
    ]);
  });

  it("shows the PLC address, rack, slot and Merker bytes for S7", () => {
    const shown = visibleConnectionFields("s7");
    for (const key of S7_FIELDS) expect(shown.has(key)).toBe(true);
    expect(shown.has("DRIVER")).toBe(true);
    expect(shown.has("POLL_MS")).toBe(true);
    expect(shown.size).toBe(S7_FIELDS.length + 2);
  });
});

describe("isDriver", () => {
  it("knows the simulator and S7, not the retired Modbus modes", () => {
    expect(isDriver("simulated")).toBe(true);
    expect(isDriver("s7")).toBe(true);
    expect(isDriver("modbus")).toBe(false);
    expect(isDriver("modbus-server")).toBe(false);
    expect(DRIVER_HINTS.s7).toMatch(/PUT\/GET/);
  });
});
