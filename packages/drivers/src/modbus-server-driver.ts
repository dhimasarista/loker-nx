import { plcAddressSchema, type LockerId } from "@loker/contracts";
import type { ModbusClient, ModbusLocker } from "./modbus-driver.js";
import {
  assertUnique,
  failure,
  type DoorState,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "./types.js";

/** Door state of door input N lives at coil DEFAULT_DOOR_OFFSET + N. */
export const DEFAULT_DOOR_OFFSET = 1000;
/** "In use" LED of the locker on unlock coil N is coil DEFAULT_LED_OFFSET + N. */
export const DEFAULT_LED_OFFSET = 2000;
/** The PLC counts as online while a request arrived within this window. */
export const DEFAULT_ONLINE_MS = 10_000;
/** How long an unlock without a deadline waits for the PLC's ack. */
export const DEFAULT_ACK_TIMEOUT_MS = 15_000;

const MAX_ADDRESS = 65_535;

/**
 * The handlers `modbus-serial`'s ServerTCP calls, in its synchronous form
 * (address, unitID) for reads and (address, value, unitID) for writes. The
 * unit id is checked by the server before a handler runs.
 */
export type ModbusServerVector = {
  getCoil(address: number, unitId: number): boolean;
  getDiscreteInput(address: number, unitId: number): boolean;
  getInputRegister(address: number, unitId: number): number;
  getHoldingRegister(address: number, unitId: number): number;
  setCoil(address: number, value: boolean, unitId: number): void;
  setRegister(address: number, value: number, unitId: number): void;
};

export type ModbusServerDriverOptions = {
  readonly lockers?: readonly ModbusLocker[];
  readonly doorOffset?: number;
  /**
   * LED coil of a locker is ledOffset + locker.coil, read by the PLC.
   * null turns the LED coils off. Default DEFAULT_LED_OFFSET.
   */
  readonly ledOffset?: number | null;
  readonly onlineMs?: number;
  readonly ackTimeoutMs?: number;
  /** Injected for deterministic tests. Default Date.now. */
  readonly clock?: () => number;
  /** Runs fn once after ms, returns a cancel function. Default setTimeout. */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
};

type PendingUnlock = {
  readonly lockerId: LockerId;
  readonly coil: number;
  readonly promise: Promise<UnlockResult>;
  readonly settle: (result: UnlockResult) => void;
};

type LockerMap = {
  readonly lockers: readonly ModbusLocker[];
  readonly byId: ReadonlyMap<LockerId, ModbusLocker>;
  readonly byCoil: ReadonlyMap<number, ModbusLocker>;
  readonly doorAddresses: ReadonlySet<number>;
  readonly byLed: ReadonlyMap<number, ModbusLocker>;
};

const realSchedule = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/**
 * Driver for the mode where loker-nx is the Modbus TCP server and the PLC is
 * the client. Nothing is pushed to the PLC; the PLC polls us:
 * - coil `locker.coil` is the unlock request. unlock() raises it and waits
 *   until the PLC writes it back to 0 (the ack), or clears it itself at the
 *   deadline and answers io_error (the gateway then checks the door).
 * - the PLC writes door state to coil `doorOffset + locker.doorInput`,
 *   ON = open. Unknown until the PLC wrote it.
 * - coil `ledOffset + locker.coil` is 1 while the locker is in use; the
 *   gateway feeds it with setInUse(), the PLC copies it to the locker LED.
 *   Writes from the PLC there are ignored.
 * - the PLC is online while a request arrived within `onlineMs`.
 * The network side (ServerTCP, allow list, bind retries) is the gateway's.
 */
export class ModbusServerDriver implements LockerDriver, ModbusClient {
  /** unlock() resolves on the PLC's ack, so the gateway must not await it in line. */
  readonly waitsForAck = true;
  readonly vector: ModbusServerVector;
  private readonly doorOffset: number;
  private readonly ledOffset: number | null;
  private readonly onlineMs: number;
  private readonly ackTimeoutMs: number;
  private readonly clock: () => number;
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private map: LockerMap;
  private pending: ReadonlyMap<LockerId, PendingUnlock> = new Map();
  private doors: ReadonlyMap<number, boolean> = new Map();
  private inUse: ReadonlySet<LockerId> = new Set();
  private lastRequestAt: number | null = null;
  private peerHint: string | null = null;
  private peer: string | null = null;
  private listenError: string | null = null;

  constructor(options: ModbusServerDriverOptions = {}) {
    this.doorOffset = checkInt(
      "doorOffset",
      options.doorOffset,
      DEFAULT_DOOR_OFFSET,
      0,
    );
    this.ledOffset =
      options.ledOffset === null
        ? null
        : checkInt("ledOffset", options.ledOffset, DEFAULT_LED_OFFSET, 0);
    this.onlineMs = checkInt(
      "onlineMs",
      options.onlineMs,
      DEFAULT_ONLINE_MS,
      1,
    );
    this.ackTimeoutMs = checkInt(
      "ackTimeoutMs",
      options.ackTimeoutMs,
      DEFAULT_ACK_TIMEOUT_MS,
      1,
    );
    this.clock = options.clock ?? Date.now;
    this.schedule = options.schedule ?? realSchedule;
    this.map = buildMap(
      options.lockers ?? [],
      this.doorOffset,
      this.ledOffset,
    );
    this.vector = this.createVector();
  }

  /** Swaps the locker map; pending unlocks of lockers that left it fail. */
  setLockers(lockers: readonly ModbusLocker[]): void {
    const next = buildMap(lockers, this.doorOffset, this.ledOffset);
    for (const p of this.pending.values()) {
      if (next.byId.get(p.lockerId)?.address.coil !== p.coil) {
        p.settle(
          failure("unknown_locker", `locker ${p.lockerId} left the map`),
        );
      }
    }
    this.map = next;
    this.doors = new Map(
      [...this.doors].filter(([address]) => next.doorAddresses.has(address)),
    );
  }

  /** Lockers whose LED coil reads 1; every other mapped locker reads 0. */
  setInUse(lockerIds: Iterable<LockerId>): void {
    this.inUse = new Set(lockerIds);
  }

  unlock(lockerId: LockerId, deadline?: Date): Promise<UnlockResult> {
    const started = this.begin(lockerId, deadline);
    return "promise" in started ? started.promise : Promise.resolve(started);
  }

  async readState(): Promise<ReadStateResult> {
    const down = this.offlineReason();
    if (down) return failure("offline", down);
    const states = this.map.lockers.map((l) => ({
      lockerId: l.id,
      door: this.doorOf(l),
    }));
    return { ok: true, states };
  }

  /** Remote address of the socket that sent the request being handled next. */
  noteClient(address: string): void {
    this.peerHint = address;
  }

  /** Client address of the last valid request, null before the first one. */
  lastClient(): string | null {
    return this.peer;
  }

  /** Set by the network side when listening fails; null once it listens. */
  setListenError(message: string | null): void {
    this.listenError = message;
  }

  /** Clears every unlock coil and fails the unlocks still waiting. */
  close(): void {
    for (const p of this.pending.values()) {
      p.settle(failure("offline", "modbus server stopped"));
    }
  }

  /** Sistem page pulse: raises a mapped unlock coil, does not wait for the ack. */
  async writeCoil(address: number, value: boolean): Promise<void> {
    if (!value) return;
    const locker = this.map.byCoil.get(address);
    if (!locker) {
      throw new Error(`coil ${address} is not an unlock coil of any locker`);
    }
    const started = this.begin(locker.id, undefined);
    if (!("promise" in started)) {
      throw new Error(`${started.code}: ${started.message}`);
    }
  }

  /** Sistem page read: door input N is the bit the PLC wrote at offset + N. */
  async readDiscreteInputs(
    address: number,
    length: number,
  ): Promise<boolean[]> {
    return Array.from(
      { length },
      (_, i) => this.doors.get(this.doorOffset + address + i) ?? false,
    );
  }

  private begin(
    lockerId: LockerId,
    deadline: Date | undefined,
  ): PendingUnlock | Exclude<UnlockResult, { ok: true }> {
    const locker = this.map.byId.get(lockerId);
    if (!locker) return failure("unknown_locker", `unknown locker ${lockerId}`);
    const down = this.offlineReason();
    if (down) return failure("offline", down);
    const existing = this.pending.get(lockerId);
    if (existing) return existing;
    const waitMs = deadline
      ? deadline.getTime() - this.clock()
      : this.ackTimeoutMs;
    if (waitMs <= 0)
      return failure("io_error", "unlock deadline already passed");
    return this.raise(locker, waitMs);
  }

  private raise(locker: ModbusLocker, waitMs: number): PendingUnlock {
    let resolve!: (result: UnlockResult) => void;
    const promise = new Promise<UnlockResult>((r) => {
      resolve = r;
    });
    let cancel: () => void = () => undefined;
    const entry: PendingUnlock = {
      lockerId: locker.id,
      coil: locker.address.coil,
      promise,
      settle: (result) => {
        cancel();
        if (this.pending.get(locker.id) !== entry) return;
        const next = new Map(this.pending);
        next.delete(locker.id);
        this.pending = next;
        resolve(result);
      },
    };
    this.pending = new Map(this.pending).set(locker.id, entry);
    cancel = this.schedule(() => {
      entry.settle(
        failure(
          "io_error",
          `PLC did not acknowledge the unlock within ${waitMs} ms`,
        ),
      );
    }, waitMs);
    return entry;
  }

  private createVector(): ModbusServerVector {
    return {
      getCoil: (address) => {
        this.touch();
        return (
          this.pendingAt(address) !== undefined ||
          this.doorBit(address) ||
          this.ledBit(address)
        );
      },
      getDiscreteInput: (address) => {
        this.touch();
        return this.doorBit(address);
      },
      getInputRegister: (address) => {
        this.touch();
        return this.doorBit(address) ? 1 : 0;
      },
      getHoldingRegister: () => {
        this.touch();
        return 0;
      },
      setCoil: (address, value) => {
        this.touch();
        this.onCoilWrite(address, value);
      },
      setRegister: () => {
        this.touch();
      },
    };
  }

  /**
   * Falling edge on an unlock coil is the ack; door coils store the state.
   * LED coils belong to us, so a PLC write there changes nothing.
   */
  private onCoilWrite(address: number, value: boolean): void {
    const waiting = this.pendingAt(address);
    if (waiting && !value) {
      waiting.settle({ ok: true });
      return;
    }
    if (this.map.doorAddresses.has(address)) {
      this.doors = new Map(this.doors).set(address, value);
    }
  }

  private touch(): void {
    const now = this.clock();
    if (
      this.lastRequestAt === null ||
      now - this.lastRequestAt >= this.onlineMs
    ) {
      // Back after a gap: the PLC must report every door again.
      this.doors = new Map();
    }
    this.lastRequestAt = now;
    this.peer = this.peerHint ?? this.peer;
  }

  private offlineReason(): string | null {
    if (this.listenError) return this.listenError;
    const last = this.lastRequestAt;
    if (last !== null && this.clock() - last < this.onlineMs) return null;
    return `no Modbus client request within ${this.onlineMs} ms`;
  }

  private pendingAt(address: number): PendingUnlock | undefined {
    const locker = this.map.byCoil.get(address);
    return locker ? this.pending.get(locker.id) : undefined;
  }

  private doorBit(address: number): boolean {
    return this.doors.get(address) ?? false;
  }

  private ledBit(address: number): boolean {
    const locker = this.map.byLed.get(address);
    return locker !== undefined && this.inUse.has(locker.id);
  }

  private doorOf(locker: ModbusLocker): DoorState {
    const bit = this.doors.get(this.doorOffset + locker.address.doorInput);
    if (bit === undefined) return "unknown";
    return bit ? "open" : "closed";
  }
}

function checkInt(
  name: string,
  value: number | undefined,
  fallback: number,
  min: number,
): number {
  const v = value ?? fallback;
  if (!Number.isSafeInteger(v) || v < min) {
    throw new RangeError(`${name} must be an integer >= ${min}, got ${v}`);
  }
  return v;
}

function buildMap(
  lockers: readonly ModbusLocker[],
  doorOffset: number,
  ledOffset: number | null,
): LockerMap {
  for (const locker of lockers) {
    if (!plcAddressSchema.safeParse(locker.address).success) {
      throw new RangeError(`invalid PLC address for locker ${locker.id}`);
    }
    const door = doorOffset + locker.address.doorInput;
    if (door > MAX_ADDRESS) {
      throw new RangeError(
        `door address ${door} of locker ${locker.id} is past ${MAX_ADDRESS}`,
      );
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
  const doorAddresses = new Set(
    lockers.map((l) => doorOffset + l.address.doorInput),
  );
  for (const locker of lockers) {
    if (doorAddresses.has(locker.address.coil)) {
      throw new RangeError(
        `coil ${locker.address.coil} of locker ${locker.id} collides with a door address`,
      );
    }
  }
  const byCoil = new Map(lockers.map((l) => [l.address.coil, l]));
  return {
    lockers,
    byId: new Map(lockers.map((l) => [l.id, l])),
    byCoil,
    doorAddresses,
    byLed: buildLedMap(lockers, ledOffset, byCoil, doorAddresses),
  };
}

function buildLedMap(
  lockers: readonly ModbusLocker[],
  ledOffset: number | null,
  byCoil: ReadonlyMap<number, ModbusLocker>,
  doorAddresses: ReadonlySet<number>,
): ReadonlyMap<number, ModbusLocker> {
  if (ledOffset === null) return new Map();
  const byLed = new Map<number, ModbusLocker>();
  for (const locker of lockers) {
    const led = ledOffset + locker.address.coil;
    if (led > MAX_ADDRESS) {
      throw new RangeError(
        `LED address ${led} of locker ${locker.id} is past ${MAX_ADDRESS}`,
      );
    }
    if (byCoil.has(led) || doorAddresses.has(led)) {
      throw new RangeError(
        `LED address ${led} of locker ${locker.id} collides with an unlock or door address`,
      );
    }
    byLed.set(led, locker);
  }
  return byLed;
}
