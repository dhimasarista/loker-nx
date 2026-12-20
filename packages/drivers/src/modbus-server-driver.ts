import { plcAddressSchema, type LockerId } from "@loker/contracts";
import type { ModbusClient, ModbusLocker } from "./modbus-driver.js";
import {
  CMD_REGISTER,
  FB_REGISTER,
  HEARTBEAT_BIT,
  REGISTER_SLOTS,
  bitOf,
  isSlot,
  packCmd,
  requestBit,
  stateBit,
} from "./register-map.js";
import {
  assertUnique,
  failure,
  type DoorState,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "./types.js";

/** The PLC counts as online while a request arrived within this window. */
export const DEFAULT_ONLINE_MS = 10_000;
/** How long an unlock without a deadline waits for the PLC's ack. */
export const DEFAULT_ACK_TIMEOUT_MS = 15_000;
/** PLC_HB unchanged this long while requests arrive = PLC not responding. */
export const DEFAULT_HEARTBEAT_MS = 10_000;
/** SYS_HB flips every period (1 s: on for one second, off for the next). */
export const SYS_HB_PERIOD_MS = 1000;

const WORD_MASK = 0xffff;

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
  readonly onlineMs?: number;
  readonly ackTimeoutMs?: number;
  readonly heartbeatMs?: number;
  /** Injected for deterministic tests. Default Date.now. */
  readonly clock?: () => number;
  /** Runs fn once after ms, returns a cancel function. Default setTimeout. */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
};

/** Both registers as the PLC sees them; fb null = not written since the last gap. */
export type RegisterSnapshot = {
  readonly cmd: number;
  readonly fb: number | null;
};

type PendingUnlock = {
  readonly lockerId: LockerId;
  readonly slot: number;
  readonly promise: Promise<UnlockResult>;
  readonly settle: (result: UnlockResult) => void;
};

type LockerMap = {
  readonly lockers: readonly ModbusLocker[];
  readonly byId: ReadonlyMap<LockerId, ModbusLocker>;
  readonly bySlot: ReadonlyMap<number, ModbusLocker>;
};

const realSchedule = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/**
 * Driver for the mode where loker-nx is the Modbus TCP server and the PLC is
 * the client, on register map v2 (see register-map.ts). Nothing is pushed;
 * the PLC polls CMD and writes FB:
 * - unlock() sets OPEN_REQ of the locker's slot and resolves once the PLC
 *   answers OPEN_ACK = 1; OPEN_REQ then drops to 0. Without an ack by the
 *   deadline OPEN_REQ drops and unlock() answers io_error.
 * - IN_USE follows setInUse(); SYS_HB flips every second from the clock.
 * - DOOR_OPEN in FB is the door state, unknown until the PLC wrote FB.
 * - the PLC is online while a request arrived within `onlineMs` and PLC_HB
 *   changed within `heartbeatMs`.
 * The network side (ServerTCP, approval gate, unit ids) is @loker/plc-runtime's.
 */
export class ModbusServerDriver implements LockerDriver, ModbusClient {
  /** unlock() resolves on the PLC's ack, so the PLC loop must not await it in line. */
  readonly waitsForAck = true;
  readonly vector: ModbusServerVector;
  private readonly onlineMs: number;
  private readonly ackTimeoutMs: number;
  private readonly heartbeatMs: number;
  private readonly clock: () => number;
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private map: LockerMap;
  private pending: ReadonlyMap<LockerId, PendingUnlock> = new Map();
  /**
   * Pending unlocks whose OPEN_REQ is on the wire. A request raised while
   * the PLC still holds OPEN_ACK of an earlier one waits for that ack to
   * drop first, so the stale ack cannot complete it.
   */
  private armed: ReadonlySet<LockerId> = new Set();
  private fb: number | null = null;
  private inUse: ReadonlySet<LockerId> = new Set();
  private lastRequestAt: number | null = null;
  private heartbeatAt: number | null = null;
  private peerHint: string | null = null;
  private peer: string | null = null;
  private listenError: string | null = null;

  constructor(options: ModbusServerDriverOptions = {}) {
    this.onlineMs = checkInt("onlineMs", options.onlineMs, DEFAULT_ONLINE_MS);
    this.ackTimeoutMs = checkInt(
      "ackTimeoutMs",
      options.ackTimeoutMs,
      DEFAULT_ACK_TIMEOUT_MS,
    );
    this.heartbeatMs = checkInt(
      "heartbeatMs",
      options.heartbeatMs,
      DEFAULT_HEARTBEAT_MS,
    );
    this.clock = options.clock ?? Date.now;
    this.schedule = options.schedule ?? realSchedule;
    this.map = buildMap(options.lockers ?? []);
    this.vector = this.createVector();
  }

  /** Swaps the locker map; pending unlocks of lockers that moved or left fail. */
  setLockers(lockers: readonly ModbusLocker[]): void {
    const next = buildMap(lockers);
    for (const p of this.pending.values()) {
      if (next.byId.get(p.lockerId)?.address.coil !== p.slot) {
        p.settle(
          failure("unknown_locker", `locker ${p.lockerId} left the map`),
        );
      }
    }
    this.map = next;
  }

  /** Lockers whose IN_USE bit reads 1; every other mapped locker reads 0. */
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
      door: this.doorOf(l.address.coil),
    }));
    return { ok: true, states };
  }

  /** CMD as the PLC reads it now, and the last FB the PLC wrote. */
  registers(): RegisterSnapshot {
    return { cmd: this.cmdWord(), fb: this.fb };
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

  /** Clears every OPEN_REQ and fails the unlocks still waiting. */
  close(): void {
    for (const p of this.pending.values()) {
      p.settle(failure("offline", "modbus server stopped"));
    }
  }

  /**
   * Sistem page pulse: `address` is a register slot (the locker's coil
   * column). Sets OPEN_REQ like the Open button and does not wait for the
   * ack; the PLC answers within the ack timeout.
   */
  async writeCoil(address: number, value: boolean): Promise<void> {
    if (!value) return;
    const locker = this.map.bySlot.get(address);
    if (!locker) {
      throw new Error(`register slot ${address} has no locker`);
    }
    const started = this.begin(locker.id, undefined);
    if (!("promise" in started)) {
      throw new Error(`${started.code}: ${started.message}`);
    }
  }

  /**
   * Sistem page read: entry i is DOOR_OPEN of slot address + i from the last
   * FB. Throws while the PLC is offline or has not written FB yet.
   */
  async readDiscreteInputs(
    address: number,
    length: number,
  ): Promise<boolean[]> {
    const down = this.offlineReason();
    if (down) throw new Error(`offline: ${down}`);
    const fb = this.fb;
    if (fb === null) throw new Error("the PLC has not written FB (HR1) yet");
    return Array.from({ length }, (_, i) => {
      const slot = address + i;
      return isSlot(slot) && bitOf(fb, stateBit(slot));
    });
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
    const slot = locker.address.coil;
    const entry: PendingUnlock = {
      lockerId: locker.id,
      slot,
      promise,
      settle: (result) => {
        cancel();
        if (this.pending.get(locker.id) !== entry) return;
        const next = new Map(this.pending);
        next.delete(locker.id);
        this.pending = next;
        this.disarm(locker.id);
        resolve(result);
      },
    };
    this.pending = new Map(this.pending).set(locker.id, entry);
    if (!this.ackHeld(slot)) this.arm(locker.id);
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
      getCoil: () => this.touchAnd(false),
      getDiscreteInput: () => this.touchAnd(false),
      getInputRegister: () => this.touchAnd(0),
      getHoldingRegister: (address) => {
        this.touch();
        if (address === CMD_REGISTER) return this.cmdWord();
        if (address === FB_REGISTER) return this.fb ?? 0;
        return 0;
      },
      setCoil: () => {
        this.touch();
      },
      setRegister: (address, value) => {
        this.touch();
        // CMD belongs to us and other addresses mean nothing: accepted, no effect.
        if (address === FB_REGISTER) this.onFeedback(value & WORD_MASK);
      },
    };
  }

  /** OPEN_ACK completes an armed request; a dropped ack arms a waiting one. */
  private onFeedback(word: number): void {
    const previous = this.fb;
    if (
      previous !== null &&
      bitOf(previous, HEARTBEAT_BIT) !== bitOf(word, HEARTBEAT_BIT)
    ) {
      this.heartbeatAt = this.clock();
    }
    this.fb = word;
    for (const p of this.pending.values()) {
      const acked = bitOf(word, requestBit(p.slot));
      if (!this.armed.has(p.lockerId)) {
        if (!acked) this.arm(p.lockerId);
      } else if (acked) {
        p.settle({ ok: true });
      }
    }
  }

  private cmdWord(): number {
    const requests: number[] = [];
    for (const p of this.pending.values()) {
      if (this.armed.has(p.lockerId)) requests.push(p.slot);
    }
    const inUse = this.map.lockers
      .filter((l) => this.inUse.has(l.id))
      .map((l) => l.address.coil);
    const sysHb = Math.floor(this.clock() / SYS_HB_PERIOD_MS) % 2 === 1;
    return packCmd({ requests, inUse, sysHb });
  }

  private ackHeld(slot: number): boolean {
    return this.fb !== null && bitOf(this.fb, requestBit(slot));
  }

  private arm(lockerId: LockerId): void {
    this.armed = new Set(this.armed).add(lockerId);
  }

  private disarm(lockerId: LockerId): void {
    if (!this.armed.has(lockerId)) return;
    const next = new Set(this.armed);
    next.delete(lockerId);
    this.armed = next;
  }

  private touchAnd<T>(value: T): T {
    this.touch();
    return value;
  }

  private touch(): void {
    const now = this.clock();
    if (
      this.lastRequestAt === null ||
      now - this.lastRequestAt >= this.onlineMs
    ) {
      // Back after a gap: the PLC must report FB again, PLC_HB gets a fresh window.
      this.fb = null;
      this.heartbeatAt = now;
    }
    this.lastRequestAt = now;
    this.peer = this.peerHint ?? this.peer;
  }

  private offlineReason(): string | null {
    if (this.listenError) return this.listenError;
    const now = this.clock();
    const last = this.lastRequestAt;
    if (last === null || now - last >= this.onlineMs) {
      return `no Modbus client request within ${this.onlineMs} ms`;
    }
    if (
      this.heartbeatAt !== null &&
      now - this.heartbeatAt >= this.heartbeatMs
    ) {
      return `PLC not responding: PLC_HB (FB bit 15) has not changed for ${this.heartbeatMs} ms`;
    }
    return null;
  }

  private doorOf(slot: number): DoorState {
    if (this.fb === null) return "unknown";
    return bitOf(this.fb, stateBit(slot)) ? "open" : "closed";
  }
}

function checkInt(
  name: string,
  value: number | undefined,
  fallback: number,
): number {
  const v = value ?? fallback;
  if (!Number.isSafeInteger(v) || v < 1) {
    throw new RangeError(`${name} must be an integer >= 1, got ${v}`);
  }
  return v;
}

/** The locker's coil column is its register slot, 0..5. */
function buildMap(lockers: readonly ModbusLocker[]): LockerMap {
  for (const locker of lockers) {
    if (!plcAddressSchema.safeParse(locker.address).success) {
      throw new RangeError(`invalid PLC address for locker ${locker.id}`);
    }
    if (!isSlot(locker.address.coil)) {
      throw new RangeError(
        `coil ${locker.address.coil} of locker ${locker.id} is not a register slot 0..${REGISTER_SLOTS - 1}`,
      );
    }
  }
  assertUnique(
    lockers.map((l) => l.id),
    "locker id",
  );
  assertUnique(
    lockers.map((l) => l.address.coil),
    "register slot",
  );
  return {
    lockers,
    byId: new Map(lockers.map((l) => [l.id, l])),
    bySlot: new Map(lockers.map((l) => [l.address.coil, l])),
  };
}
