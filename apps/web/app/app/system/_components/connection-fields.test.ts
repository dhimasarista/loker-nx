import { describe, expect, it } from "vitest";
import { visibleConnectionFields } from "./connection-fields";

const list = (
  driver: Parameters<typeof visibleConnectionFields>[0],
  t: "tcp" | "rtu",
) => [...visibleConnectionFields(driver, t)].sort();

describe("visibleConnectionFields", () => {
  it("shows only mode and interval for the simulator", () => {
    expect(list("simulated", "tcp")).toEqual(["DRIVER", "POLL_MS"]);
  });

  it("shows the listening address for server mode, never serial or client fields", () => {
    const shown = visibleConnectionFields("modbus-server", "rtu");
    expect(shown.has("MODBUS_SERVER_HOST")).toBe(true);
    expect(shown.has("MODBUS_SERVER_PORT")).toBe(true);
    expect(shown.has("MODBUS_UNIT_ID")).toBe(true);
    expect(shown.has("MODBUS_SERIAL_PATH")).toBe(false);
    expect(shown.has("MODBUS_HOST")).toBe(false);
  });

  it("TCP client needs host and port, not serial", () => {
    const shown = visibleConnectionFields("modbus", "tcp");
    expect(shown.has("MODBUS_HOST")).toBe(true);
    expect(shown.has("MODBUS_PORT")).toBe(true);
    expect(shown.has("MODBUS_SERIAL_PATH")).toBe(false);
    expect(shown.has("MODBUS_BAUD")).toBe(false);
  });

  it("RTU client needs serial path and baud, not host or port", () => {
    const shown = visibleConnectionFields("modbus", "rtu");
    expect(shown.has("MODBUS_SERIAL_PATH")).toBe(true);
    expect(shown.has("MODBUS_BAUD")).toBe(true);
    expect(shown.has("MODBUS_HOST")).toBe(false);
    expect(shown.has("MODBUS_PORT")).toBe(false);
  });
});
