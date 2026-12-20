export type Driver = "simulated" | "modbus" | "modbus-server";
export type Transport = "tcp" | "rtu";

/**
 * Which connection inputs matter for the chosen mode and transport. The rest
 * stay in the form, hidden, so what an admin saved earlier is not lost when
 * they flip the mode back and forth.
 */
export function visibleConnectionFields(
  driver: Driver,
  transport: Transport,
): ReadonlySet<string> {
  const shown = new Set(["DRIVER", "POLL_MS"]);
  if (driver === "modbus-server") {
    for (const key of [
      "MODBUS_UNIT_ID",
      "MODBUS_SERVER_HOST",
      "MODBUS_SERVER_PORT",
    ]) {
      shown.add(key);
    }
  }
  if (driver === "modbus") {
    shown.add("MODBUS_TRANSPORT");
    shown.add("MODBUS_UNIT_ID");
    const link =
      transport === "tcp"
        ? ["MODBUS_HOST", "MODBUS_PORT"]
        : ["MODBUS_SERIAL_PATH", "MODBUS_BAUD"];
    for (const key of link) shown.add(key);
  }
  return shown;
}

export const DRIVER_HINTS: Readonly<Record<Driver, string>> = {
  simulated: "No PLC. Doors and pulses are simulated, for testing.",
  "modbus-server":
    "The PLC (for example Siemens MB_CLIENT) connects to the address below and uses register map v2: it reads CMD at holding register 0 and writes FB to holding register 1. New clients must be approved under PLC connection requests.",
  modbus: "This system connects to the PLC as a client.",
};

export function isDriver(value: string): value is Driver {
  return (
    value === "simulated" || value === "modbus" || value === "modbus-server"
  );
}

export function isTransport(value: string): value is Transport {
  return value === "tcp" || value === "rtu";
}
