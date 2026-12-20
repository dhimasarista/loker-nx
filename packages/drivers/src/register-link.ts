import {
  plcAddressSchema,
  type LockerId,
  type PlcAddress,
} from "@loker/contracts";
import {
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

/** The PLC counts as online while an exchange succeeded within this window. */
export const DEFAULT_ONLINE_MS = 10_000;
/** How long an unlock without a deadline waits for the PLC's ack. */
export const DEFAULT_ACK_TIMEOUT_MS = 15_000;
/** PLC_HB unchanged this long while exchanges succeed = PLC not responding. */
export const DEFAULT_HEARTBEAT_MS = 10_000;
/** SYS_HB flips every period (1 s: on for one second, off for the next). */
export const SYS_HB_PERIOD_MS = 1000;

const WORD_MASK = 0xffff;

/** A locker and where it sits on the PLC: `coil` is its register slot 0..5. */
export type MappedLocker = {
  readonly id: LockerId;
  readonly address: PlcAddress;
};

export type RegisterLinkOptions = {
  readonly lockers?: readonly MappedLocker[];
  readonly onlineMs?: number;
  readonly ackTimeoutMs?: number;
  readonly heartbeatMs?: number;
  /** Injected for deterministic tests. Default Date.now. */
  readonly clock?: () => number;
  /** Runs fn once after ms, returns a cancel function. Default setTimeout. */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
};

/** Both words as loker-nx sees them; fb null = not read since the link came up. */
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
  readonly lockers: readonly MappedLocker[];
  readonly byId: ReadonlyMap<LockerId, MappedLocker>;
  readonly bySlot: ReadonlyMap<number, MappedLocker>;
};

export const realSchedule = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/**
 * The CMD/FB lifecycle of docs/spesifikasi-s7-plc.md, independent of how
 * the two words travel. A transport reads FB, hands it to feedback(), writes
 * cmdWord() back and reports exchanged() or linkDown():
 * - unlock() sets OPEN_REQ of the locker's slot and resolves once FB shows
 *   OPEN_ACK = 1; OPEN_REQ then drops to 0. Without an ack by the deadline
 *   OPEN_REQ drops and unlock() answers io_error. A request raised while
 *   the PLC still holds the ack of an earlier one waits for that ack to
 *   drop first, so the stale ack cannot complete it.
 * - IN_USE follows setInUse(); SYS_HB flips every second from the clock.
 * - DOOR_OPEN in FB is the door state, unknown until FB was read.
 * - the PLC is online while an exchange succeeded within `onlineMs`, the
 *   last one did not fail, and PLC_HB changed within `heartbeatMs`.
 */
export class RegisterLink implements LockerDriver {
  /** unlock() resolves on the PLC's ack, so the PLC loop must not await it in line. */
  readonly waitsForAck = true;
  protected readonly clock: () => number;
  protected readonly schedule: (fn: () => void, ms: number) => () => void;
  private readonly onlineMs: number;
  private readonly ackTimeoutMs: number;
  private readonly heartbeatMs: number;
  private map: LockerMap;
  private pending: ReadonlyMap<LockerId, PendingUnlock> = new Map();
  /** Pending unlocks whose OPEN_REQ is in CMD. */
  private armed: ReadonlySet<LockerId> = new Set();
  private fb: number | null = null;
  private inUse: ReadonlySet<LockerId> = new Set();
  private exchangedAt: number | null = null;
  private heartbeatAt: number | null = null;
  private down: string | null = null;

  constructor(options: RegisterLinkOptions = {}) {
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
  }

  /** Swaps the locker map; pending unlocks of lockers that moved or left fail. */
  setLockers(lockers: readonly MappedLocker[]): void {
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

  /** CMD as loker-nx writes it now, and the last FB read. */
  registers(): RegisterSnapshot {
    return { cmd: this.cmdWord(), fb: this.fb };
  }

  /** Epoch ms of the last complete exchange, null before the first one. */
  lastExchangeAt(): number | null {
    return this.exchangedAt;
  }

  /**
   * The CMD word: OPEN_REQ of armed unlocks, IN_USE of lockers in use,
   * SYS_HB from the clock. Bits 12..14 stay 0.
   */
  cmdWord(): number {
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

  /**
   * FB as just read from the PLC. OPEN_ACK completes an armed request, a
   * dropped ack arms a waiting one, a PLC_HB change restarts its window.
   * The first FB after the link came up opens a fresh PLC_HB window.
   */
  feedback(fb: number): void {
    const word = fb & WORD_MASK;
    const previous = this.fb;
    if (
      previous === null ||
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

  /** A whole exchange (FB read, CMD written when due) succeeded. */
  exchanged(): void {
    this.exchangedAt = this.clock();
    this.down = null;
  }

  /** The transport failed: offline with this reason, FB forgotten. */
  linkDown(reason: string): void {
    this.down = reason;
    this.fb = null;
  }

  /** Fails the unlocks still waiting; CMD then carries no OPEN_REQ. */
  close(): void {
    for (const p of this.pending.values()) {
      p.settle(failure("offline", "PLC link stopped"));
    }
  }

  /**
   * Sistem page: sets OPEN_REQ of a register slot like the Open button and
   * does not wait for the ack; the PLC answers within the ack timeout.
   */
  async requestOpen(slot: number): Promise<void> {
    const locker = this.map.bySlot.get(slot);
    if (!locker) {
      throw new Error(`register slot ${slot} has no locker`);
    }
    const started = this.begin(locker.id, undefined);
    if (!("promise" in started)) {
      throw new Error(`${started.code}: ${started.message}`);
    }
  }

  /**
   * Sistem page: entry i is DOOR_OPEN of slot `slot + i` from the last FB.
   * Throws while the PLC is offline or FB has not been read yet.
   */
  async readDoorBits(slot: number, count: number): Promise<boolean[]> {
    const down = this.offlineReason();
    if (down) throw new Error(`offline: ${down}`);
    const fb = this.fb;
    if (fb === null) throw new Error("FB has not been read from the PLC yet");
    return Array.from({ length: count }, (_, i) => {
      const s = slot + i;
      return isSlot(s) && bitOf(fb, stateBit(s));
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

  private raise(locker: MappedLocker, waitMs: number): PendingUnlock {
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

  protected offlineReason(): string | null {
    if (this.down) return this.down;
    const last = this.exchangedAt;
    if (last === null) return "no exchange with the PLC yet";
    const now = this.clock();
    if (now - last >= this.onlineMs) {
      return `no successful exchange with the PLC within ${this.onlineMs} ms`;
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

export function checkInt(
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
function buildMap(lockers: readonly MappedLocker[]): LockerMap {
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
