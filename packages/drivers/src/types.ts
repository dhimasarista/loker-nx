import type { CommandIntent, LockerId } from "@loker/contracts";

export type DoorState = "open" | "closed" | "unknown";

export type LockerState = {
  readonly lockerId: LockerId;
  readonly door: DoorState;
};

export type DriverErrorCode =
  "unknown_locker" | "door_stuck" | "offline" | "io_error";

export type DriverFailure = {
  readonly ok: false;
  readonly code: DriverErrorCode;
  readonly message: string;
};

export type UnlockResult = { readonly ok: true } | DriverFailure;

export type ReadStateResult =
  | { readonly ok: true; readonly states: readonly LockerState[] }
  | DriverFailure;

/**
 * The only thing the PLC loop knows about hardware. It never sees users or
 * bookings; it moves doors and reports what the doors are doing.
 */
export interface LockerDriver {
  /**
   * True when unlock() settles only after the PLC acknowledges (the S7
   * driver), which can take seconds. The PLC loop then runs each unlock beside
   * the poll loop instead of waiting for it, and passes the command deadline.
   */
  readonly waitsForAck?: boolean;
  /**
   * True when the PLC latches "occupied" (and the LED) on any door opening, so
   * an admin open of an empty locker needs a follow-up take pulse to clear it.
   */
  readonly latchesOccupied?: boolean;
  /**
   * `intent` says why the door opens (default "open"). The S7 driver picks its
   * command bit from it: take pulses the take bit, store and open the store bit.
   */
  unlock(
    lockerId: LockerId,
    deadline?: Date,
    intent?: CommandIntent,
  ): Promise<UnlockResult>;
  readState(): Promise<ReadStateResult>;
}

export function failure(code: DriverErrorCode, message: string): DriverFailure {
  return { ok: false, code, message };
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function assertUnique(
  values: readonly (string | number)[],
  label: string,
): void {
  const seen = new Set<string | number>();
  for (const value of values) {
    if (seen.has(value)) throw new RangeError(`duplicate ${label}: ${value}`);
    seen.add(value);
  }
}
