import {
  plcAddressSchema,
  type LockerId,
  type PlcAddress,
} from "@loker/contracts";
import {
  assertUnique,
  describeError,
  failure,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "./types.js";

/** Modbus FC02 returns at most 2000 discrete inputs per request. */
export const MAX_INPUT_SPAN = 2000;

/**
 * The slice of a Modbus master the driver needs. Fase 7 adds an adapter over
 * `modbus-serial` (TCP or RTU); tests pass a fake.
 *
 * The adapter owns the request timeout: every call must settle (resolve or
 * reject) within a bounded time, or the gateway loop stalls.
 */
export interface ModbusClient {
  writeCoil(address: number, value: boolean): Promise<void>;
  readDiscreteInputs(address: number, length: number): Promise<boolean[]>;
}

export type ModbusLocker = {
  readonly id: LockerId;
  readonly address: PlcAddress;
};

export type ModbusDriverOptions = {
  readonly client: ModbusClient;
  readonly lockers: readonly ModbusLocker[];
};

/**
 * Assumptions until the register map is agreed with the PLC programmer:
 * - writing `true` to a locker coil triggers one unlock; the PLC program
 *   owns the solenoid timer and resets the coil itself.
 * - a door input reads `true` while the door is open.
 *
 * An `io_error` from unlock means the outcome is unknown, not that the door
 * stayed shut: the write may have reached the PLC before the reply was lost.
 * The gateway confirms with readState before closing the command.
 */
export class ModbusDriver implements LockerDriver {
  private readonly client: ModbusClient;
  private readonly lockers: readonly ModbusLocker[];
  private readonly byId: ReadonlyMap<LockerId, ModbusLocker>;
  private readonly firstInput: number;
  private readonly inputSpan: number;

  constructor(options: ModbusDriverOptions) {
    validate(options.lockers);
    this.client = options.client;
    this.lockers = options.lockers;
    this.byId = new Map(options.lockers.map((l) => [l.id, l]));
    const inputs = options.lockers.map((l) => l.address.doorInput);
    this.firstInput = Math.min(...inputs);
    this.inputSpan = Math.max(...inputs) - this.firstInput + 1;
  }

  async unlock(lockerId: LockerId): Promise<UnlockResult> {
    const locker = this.byId.get(lockerId);
    if (!locker) return failure("unknown_locker", `unknown locker ${lockerId}`);
    try {
      await this.client.writeCoil(locker.address.coil, true);
      return { ok: true };
    } catch (error) {
      return failure("io_error", describeError(error));
    }
  }

  async readState(): Promise<ReadStateResult> {
    let inputs: boolean[];
    try {
      inputs = await this.client.readDiscreteInputs(
        this.firstInput,
        this.inputSpan,
      );
    } catch (error) {
      return failure("offline", describeError(error));
    }
    const states = this.lockers.map((l) => {
      const bit = inputs[l.address.doorInput - this.firstInput];
      const door = bit === undefined ? "unknown" : bit ? "open" : "closed";
      return { lockerId: l.id, door } as const;
    });
    return { ok: true, states };
  }
}

function validate(lockers: readonly ModbusLocker[]): void {
  if (lockers.length === 0) {
    throw new RangeError("lockers needs at least one locker");
  }
  for (const locker of lockers) {
    if (!plcAddressSchema.safeParse(locker.address).success) {
      throw new RangeError(`invalid PLC address for locker ${locker.id}`);
    }
  }
  assertUnique(
    lockers.map((l) => l.id),
    "locker id",
  );
  assertUnique(
    lockers.map((l) => l.address.coil),
    "coil",
  );
  assertUnique(
    lockers.map((l) => l.address.doorInput),
    "door input",
  );
  const inputs = lockers.map((l) => l.address.doorInput);
  const span = Math.max(...inputs) - Math.min(...inputs) + 1;
  if (span > MAX_INPUT_SPAN) {
    throw new RangeError(
      `door inputs span ${span} addresses, more than ${MAX_INPUT_SPAN} per read`,
    );
  }
}
