export type Driver = "simulated" | "s7";

/** Every S7 setting; the simulator uses none of them. */
export const S7_FIELDS = [
  "S7_HOST",
  "S7_PORT",
  "S7_RACK",
  "S7_SLOT",
  "S7_STORE_BYTE",
  "S7_TAKE_BYTE",
  "S7_DOOR_BYTE",
  "S7_OCCUPIED_BYTE",
  "S7_PULSE_MS",
  "S7_DOOR_DEBOUNCE_MS",
  "S7_TIMEOUT_MS",
] as const;

/**
 * Which connection inputs matter for the chosen mode. The rest stay in the
 * form, hidden, so what an admin saved earlier is not lost when they flip
 * the mode back and forth.
 */
export function visibleConnectionFields(driver: Driver): ReadonlySet<string> {
  const shown = new Set<string>(["DRIVER", "POLL_MS"]);
  if (driver === "s7") {
    for (const key of S7_FIELDS) shown.add(key);
  }
  return shown;
}

export const DRIVER_HINTS: Readonly<Record<Driver, string>> = {
  simulated: "No PLC. Doors and pulses are simulated, for testing.",
  s7: "This system connects to the Siemens PLC over S7 (PUT/GET, TCP port 102) and uses Merker (%M) bits: it pulses the command bits and reads the door and occupied bytes. The PLC must permit PUT/GET. No data block is needed.",
};

export function isDriver(value: string): value is Driver {
  return value === "simulated" || value === "s7";
}
