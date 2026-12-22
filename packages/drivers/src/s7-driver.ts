import {
  plcAddressSchema,
  type CommandIntent,
  type LockerId,
  type PlcAddress,
} from "@loker/contracts";
import {
  DEFAULT_MERKER_MAP,
  REGISTER_SLOTS,
  bitOf,
  openDoorBits,
  checkMerkerMap,
  commandBits,
  isSlot,
  merkerLabel,
  type MerkerBit,
  type MerkerBitWrite,
  type MerkerMap,
} from "./merker-map.js";
import {
  DEFAULT_DONE_TIMEOUT_MS,
  DEFAULT_HEARTBEAT_TIMEOUT_S,
  applyReading,
  emptyEntries,
  signalBytes,
  signalProblems,
  type ExtraFeedbackEntry,
  type ExtraSignal,
} from "./extra-feedback.js";
import { DoorDebounce } from "./door-debounce.js";
import type { S7Link } from "./s7-link.js";
import {
  assertUnique,
  describeError,
  failure,
  type DoorState,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "./types.js";

/** First wait after a failed exchange; doubles up to MAX_BACKOFF_MS. */
export const MIN_BACKOFF_MS = 1000;
export const MAX_BACKOFF_MS = 10_000;
/** The PLC counts as online while an exchange succeeded within this window. */
export const DEFAULT_ONLINE_MS = 10_000;
/** A command bit that will not go back to 0 is written this many times. */
export const CLEAR_ATTEMPTS = 3;
/** Wait between two attempts to clear a command bit. */
export const CLEAR_RETRY_MS = 200;
/** Clearing the command bits on stop may take at most this long. */
const STOP_CLEAR_MS = 1500;

export type S7DriverLog = {
  info(message: string, context?: Readonly<Record<string, unknown>>): void;
  warn(message: string, context?: Readonly<Record<string, unknown>>): void;
  error?(message: string, context?: Readonly<Record<string, unknown>>): void;
};

/** A locker and where it sits on the PLC: `coil` is its slot 0..5 (bit). */
export type MappedLocker = {
  readonly id: LockerId;
  readonly address: PlcAddress;
};

export type S7DriverOptions = Partial<MerkerMap> & {
  readonly link: S7Link;
  readonly pollMs: number;
  readonly lockers?: readonly MappedLocker[];
  readonly onlineMs?: number;
  /**
   * Optional read-only feedback signals (see extra-feedback.ts). Empty or
   * absent = off: the read, the status and the unlock behave as before.
   */
  readonly extraSignals?: readonly ExtraSignal[];
  /** A heartbeat signal that does not change this long = PLC not running. */
  readonly heartbeatTimeoutMs?: number;
  /** An unlock waits this long for a configured done signal. */
  readonly doneTimeoutMs?: number;
  /**
   * Told after an exchange when an accepted (debounced) door state changed,
   * so a listener need not wait for its own poll. Must not throw.
   */
  readonly onDoorChange?: () => void;
  readonly log?: S7DriverLog;
  readonly minBackoffMs?: number;
  readonly maxBackoffMs?: number;
  /** Injected for deterministic tests. Default Date.now. */
  readonly clock?: () => number;
  /** Runs fn once after ms, returns a cancel function. Default setTimeout. */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
};

export type S7LinkStatus = {
  readonly connected: boolean;
  /** Epoch ms of the last complete exchange. */
  readonly lastExchangeAt: number | null;
  readonly lastError: string | null;
  readonly lastErrorAt: number | null;
};

type LockerMap = {
  readonly lockers: readonly MappedLocker[];
  readonly byId: ReadonlyMap<LockerId, MappedLocker>;
  readonly bySlot: ReadonlyMap<number, MappedLocker>;
};

type Sleep = { readonly wake: () => void };

/** An unlock waiting for its done signal; woken by every exchange. */
type DoneWaiter = {
  readonly check: () => boolean;
  readonly finish: (outcome: DoneOutcome) => void;
};

type DoneOutcome = "done" | "timeout" | "stopped";

/** Failed reconnects are logged at most this often. */
export const RETRY_LOG_EVERY_MS = 60_000;

const silent: S7DriverLog = { info: () => undefined, warn: () => undefined };

export const realSchedule = (fn: () => void, ms: number) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/**
 * DRIVER=s7: loker-nx is the active S7 client and talks to the PLC through
 * Merker bits (docs/spesifikasi-s7-plc.md).
 * - Every `pollMs` one exchange reads the door and occupied bytes (whole
 *   bytes, split into one bit per locker). A failed exchange takes the link
 *   offline, closes it and retries after 1 s, doubling to 10 s.
 * - unlock() pulses one command bit: write 1, hold `pulseMs`, write 0. The
 *   bit follows the app's intent, never the occupied bit (the PLC latches that
 *   on any door opening): take gets the take bit, store and open the store
 *   bit. The occupied byte is read as feedback only. Pulses of one locker run one after the other; other bits of the byte are
 *   never written. unlock() settles once the bit is back at 0.
 * - A command bit stuck at 1 is a safety problem: clearing is retried, the
 *   failure is logged loud and kept as the last error, and every reconnect
 *   and every exchange clears what is still marked. All command bits are
 *   cleared on connect and on stop.
 * - A door change is accepted only after it was read the same for
 *   `doorDebounceMs` (switch bounce); the first reading after a connect is
 *   accepted at once. readDoorBits() stays raw for the Sistem page.
 * Nothing ever throws out of the poll loop.
 */
export class S7Driver implements LockerDriver {
  /** unlock() settles after the pulse, so the PLC loop must not await it in line. */
  readonly waitsForAck = true;
  readonly latchesOccupied = true;
  private readonly link: S7Link;
  private readonly merker: MerkerMap;
  private readonly pollMs: number;
  private readonly log: S7DriverLog;
  private readonly onlineMs: number;
  private readonly minBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly clock: () => number;
  private readonly schedule: (fn: () => void, ms: number) => () => void;
  private map: LockerMap;
  private running = false;
  private stopping = false;
  private connected = false;
  private cancelNext: (() => void) | null = null;
  private inFlight: Promise<number> | null = null;
  private backoffMs = 0;
  private retryLoggedAt = Number.NEGATIVE_INFINITY;
  private exchangedAt: number | null = null;
  private down: string | null = null;
  private lastError: { message: string; at: number } | null = null;
  private door: number | null = null;
  private readonly doorDebounce: DoorDebounce;
  private readonly onDoorChange: (() => void) | undefined;
  private occupied: number | null = null;
  private readonly extraSignals: readonly ExtraSignal[];
  private readonly extraBytes: readonly number[];
  private readonly heartbeatTimeoutMs: number;
  private readonly doneTimeoutMs: number;
  private extra: readonly ExtraFeedbackEntry[];
  /** When the first reading after (re)connect arrived: the heartbeat grace. */
  private extraSince: number | null = null;
  private doneWaiters: ReadonlySet<DoneWaiter> = new Set();
  private pulses: ReadonlyMap<LockerId, Promise<UnlockResult>> = new Map();
  private sleeps: ReadonlySet<Sleep> = new Set();
  /**
   * Command bits that may still be 1 in the PLC (a failed write of the 1 or
   * of the clearing 0), "M10.3". A pulse in progress is not listed: its own
   * clear is what ends it.
   */
  private dirty: ReadonlyMap<string, MerkerBit> = new Map();
  /** Serializes every call on the link (nodes7 runs one write at a time). */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(options: S7DriverOptions) {
    this.link = options.link;
    this.merker = checkMerkerMap({
      ...DEFAULT_MERKER_MAP,
      ...definedMerkerFields(options),
    });
    this.pollMs = checkInt("pollMs", options.pollMs, options.pollMs);
    this.log = options.log ?? silent;
    this.onlineMs = checkInt("onlineMs", options.onlineMs, DEFAULT_ONLINE_MS);
    this.minBackoffMs = checkInt(
      "minBackoffMs",
      options.minBackoffMs,
      MIN_BACKOFF_MS,
    );
    this.maxBackoffMs = Math.max(
      this.minBackoffMs,
      checkInt("maxBackoffMs", options.maxBackoffMs, MAX_BACKOFF_MS),
    );
    this.doorDebounce = new DoorDebounce(
      this.merker.doorDebounceMs,
      REGISTER_SLOTS,
    );
    this.onDoorChange = options.onDoorChange;
    this.clock = options.clock ?? Date.now;
    this.schedule = options.schedule ?? realSchedule;
    this.map = buildMap(options.lockers ?? []);
    this.extraSignals = options.extraSignals ?? [];
    const problems = signalProblems(this.extraSignals, this.merker);
    if (problems.length > 0) throw new RangeError(problems.join("; "));
    this.extraBytes = signalBytes(this.extraSignals);
    this.heartbeatTimeoutMs = checkInt(
      "heartbeatTimeoutMs",
      options.heartbeatTimeoutMs,
      DEFAULT_HEARTBEAT_TIMEOUT_S * 1000,
    );
    this.doneTimeoutMs = checkInt(
      "doneTimeoutMs",
      options.doneTimeoutMs,
      DEFAULT_DONE_TIMEOUT_MS,
    );
    this.extra = emptyEntries(this.extraSignals);
  }

  /**
   * Read-only snapshot of the extra feedback signals, one entry per bit
   * (a locker-scope signal has 6). Empty when none are configured; values
   * are null while the PLC is offline.
   */
  extraFeedback(): readonly ExtraFeedbackEntry[] {
    return this.extra;
  }

  /** Swaps the locker map. A pulse already running finishes on its own bit. */
  setLockers(lockers: readonly MappedLocker[]): void {
    this.map = buildMap(lockers);
  }

  /**
   * Starts polling. Resolves once the first exchange settled (succeeded or
   * failed, within the link timeout), so a caller can wait for the first
   * real state before reading it. Never rejects.
   */
  start(): Promise<void> {
    if (this.running) return Promise.resolve();
    this.running = true;
    const first = this.loop();
    return this.inFlight ? this.inFlight.then(() => undefined) : first;
  }

  /**
   * Stops polling, ends the pulses at once (their bits go back to 0), clears
   * every command bit once more (best effort) and closes the connection.
   */
  async stop(): Promise<void> {
    this.running = false;
    this.stopping = true;
    this.cancelNext?.();
    this.cancelNext = null;
    for (const sleep of this.sleeps) sleep.wake();
    for (const waiter of this.doneWaiters) waiter.finish("stopped");
    await this.inFlight;
    await Promise.allSettled([...this.pulses.values()]);
    if (this.connected) {
      await withTimeout(
        this.exclusive(() => this.link.writeMerkerBits(this.clearAll())),
        STOP_CLEAR_MS,
      ).catch((error: unknown) =>
        this.logError("could not clear the command bits on stop", {
          error: describeError(error),
        }),
      );
    }
    this.connected = false;
    await this.link.close().catch(() => undefined);
    this.stopping = false;
  }

  status(): S7LinkStatus {
    return {
      connected: this.connected,
      lastExchangeAt: this.exchangedAt,
      lastError: this.lastError?.message ?? null,
      lastErrorAt: this.lastError?.at ?? null,
    };
  }

  /** Epoch ms of the last complete exchange, null before the first one. */
  lastExchangeAt(): number | null {
    return this.exchangedAt;
  }

  unlock(
    lockerId: LockerId,
    deadline?: Date,
    intent: CommandIntent = "open",
  ): Promise<UnlockResult> {
    const locker = this.map.byId.get(lockerId);
    if (!locker) {
      return Promise.resolve(
        failure("unknown_locker", `unknown locker ${lockerId}`),
      );
    }
    const running = this.pulses.get(lockerId);
    if (running) return running;
    const down = this.offlineReason();
    if (down) return Promise.resolve(failure("offline", down));
    if (deadline && deadline.getTime() <= this.clock()) {
      return Promise.resolve(
        failure("io_error", "unlock deadline already passed"),
      );
    }
    const stuck = this.stuckBitOf(locker.address.coil);
    if (stuck) {
      return Promise.resolve(
        failure(
          "io_error",
          `command bit ${stuck} is still 1 after a failed clear; it is retried on every exchange`,
        ),
      );
    }
    return this.startPulse(locker, intent);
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

  /**
   * Sistem page: pulses the command bit of a slot like the Open button and
   * waits for the bit to be back at 0. Throws when that did not work.
   */
  async requestOpen(slot: number): Promise<void> {
    const locker = this.map.bySlot.get(slot);
    if (!locker) throw new Error(`register slot ${slot} has no locker`);
    const result = await this.unlock(locker.id, undefined, "open");
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  }

  /**
   * Sistem page: pulses the take bit of a slot. The PLC clears its occupied
   * latch (lamp) and also pulses the solenoid.
   */
  async requestTake(slot: number): Promise<void> {
    const locker = this.map.bySlot.get(slot);
    if (!locker) throw new Error(`register slot ${slot} has no locker`);
    const result = await this.unlock(locker.id, undefined, "take");
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  }

  /**
   * Sistem page: entry i is the occupied bit (1 = lamp lit) of slot `slot + i`
   * from the last read. Throws while the PLC is offline or nothing was read.
   */
  async readLampBits(slot: number, count: number): Promise<boolean[]> {
    const down = this.offlineReason();
    if (down) throw new Error(`offline: ${down}`);
    const occupied = this.occupied;
    if (occupied === null) {
      throw new Error("the occupied byte has not been read from the PLC yet");
    }
    return Array.from({ length: count }, (_, i) => {
      const s = slot + i;
      return isSlot(s) && bitOf(occupied, s);
    });
  }

  /**
   * Sistem page: entry i is true when the door of slot `slot + i` from
   * the last read. Throws while the PLC is offline or nothing was read yet.
   */
  async readDoorBits(slot: number, count: number): Promise<boolean[]> {
    const down = this.offlineReason();
    if (down) throw new Error(`offline: ${down}`);
    const door = this.door;
    if (door === null) {
      throw new Error("the door byte has not been read from the PLC yet");
    }
    return Array.from({ length: count }, (_, i) => {
      const s = slot + i;
      return isSlot(s) && bitOf(door, s);
    });
  }

  /** One exchange; resolves with the delay before the next. Never rejects. */
  exchange(): Promise<number> {
    return this.exclusive(async () => {
      try {
        await this.connectLocked();
        await this.clearDirtyLocked();
        // One request: the door and occupied bytes plus each extra byte once.
        const wanted = [
          ...new Set([
            this.merker.doorByte,
            this.merker.occupiedByte,
            ...this.extraBytes,
          ]),
        ];
        const read = await this.link.readMerkerBytes(wanted);
        const byByte = new Map(wanted.map((byte, i) => [byte, read[i]]));
        const rawDoor = byByte.get(this.merker.doorByte);
        const occupied = byByte.get(this.merker.occupiedByte);
        if (rawDoor === undefined || occupied === undefined) {
          throw new Error("the Merker bytes are missing from the S7 read");
        }
        const door = openDoorBits(rawDoor, this.merker.doorOpenLevel);
        const firstRead = this.door === null;
        this.door = door;
        this.occupied = occupied;
        this.exchangedAt = this.clock();
        const doorChanged = this.doorDebounce.update(door, this.exchangedAt);
        if (firstRead || doorChanged)
          this.logDoorBytes(rawDoor, door, occupied);
        this.takeExtraReading(byByte);
        this.down = null;
        if (this.backoffMs > 0) this.log.info("S7 link back online");
        this.backoffMs = 0;
        if (doorChanged) this.onDoorChange?.();
        return this.pollMs;
      } catch (error) {
        return this.fail(describeError(error));
      }
    });
  }

  /**
   * One line with the raw bytes, so what the PLC reported can be compared
   * with the doors seen on site (wiring and polarity live in the PLC).
   */
  private logDoorBytes(raw: number, door: number, occupied: number): void {
    const bits = (byte: number): string =>
      byte.toString(2).padStart(REGISTER_SLOTS, "0").slice(-REGISTER_SLOTS);
    const open = Array.from({ length: REGISTER_SLOTS }, (_, s) => s)
      .filter((s) => bitOf(door, s))
      .map((s) => s + 1);
    this.log.info("door byte read from the PLC", {
      door: `MB${this.merker.doorByte}=0b${bits(raw)}`,
      open: open.length > 0 ? `LOKER ${open.join(", ")}` : "none",
      occupied: `MB${this.merker.occupiedByte}=0b${bits(occupied)}`,
    });
  }

  /** Connects when needed; a fresh connection starts with every command bit at 0. */
  private async connectLocked(): Promise<void> {
    if (this.connected) return;
    await this.link.connect();
    this.connected = true;
    this.log.info("S7 link connected");
    await this.link.writeMerkerBits(this.clearAll());
    this.dirty = new Map();
  }

  private async clearDirtyLocked(): Promise<void> {
    if (this.dirty.size === 0) return;
    const writes = [...this.dirty.values()].map((b) => ({
      ...b,
      value: false,
    }));
    await this.link.writeMerkerBits(writes);
    this.dirty = new Map();
  }

  private clearAll(): MerkerBitWrite[] {
    return commandBits(this.merker).map((b) => ({ ...b, value: false }));
  }

  private async fail(message: string): Promise<number> {
    const first = this.backoffMs === 0;
    this.backoffMs = first
      ? this.minBackoffMs
      : Math.min(this.maxBackoffMs, this.backoffMs * 2);
    await this.dropLink(message);
    const context = { error: message, retryInMs: this.backoffMs };
    // Once per failure streak at warn level; the retries are quieter.
    if (first) this.log.warn("S7 link failed", context);
    else if (this.clock() - this.retryLoggedAt >= RETRY_LOG_EVERY_MS) {
      // A PLC that stays down fails every 10 s; one line a minute is enough.
      this.retryLoggedAt = this.clock();
      this.log.info("S7 link retry failed", context);
    }
    return this.backoffMs;
  }

  /** Offline with this reason, door and occupied bytes forgotten. */
  private async dropLink(message: string): Promise<void> {
    this.lastError = { message, at: this.clock() };
    this.down = message;
    this.door = null;
    this.doorDebounce.reset();
    this.occupied = null;
    this.extra = emptyEntries(this.extraSignals);
    this.extraSince = null;
    this.connected = false;
    await this.link.close().catch(() => undefined);
  }

  private startPulse(
    locker: MappedLocker,
    intent: CommandIntent,
  ): Promise<UnlockResult> {
    const bit: MerkerBit = {
      byte: intent === "take" ? this.merker.takeByte : this.merker.storeByte,
      bit: locker.address.coil,
    };
    const job = this.pulse(bit).finally(() => {
      const next = new Map(this.pulses);
      next.delete(locker.id);
      this.pulses = next;
    });
    this.pulses = new Map(this.pulses).set(locker.id, job);
    return job;
  }

  /** Write 1, hold, write 0. Never rejects. */
  private async pulse(bit: MerkerBit): Promise<UnlockResult> {
    const label = merkerLabel(bit);
    try {
      await this.exclusive(async () => {
        if (!this.connected) throw new Error("S7 not connected");
        await this.link.writeMerkerBits([{ ...bit, value: true }]);
      });
    } catch (error) {
      const message = `S7 write of ${label} failed: ${describeError(error)}`;
      // The PLC may or may not have taken the 1: the next connect clears it.
      this.markDirty(label, bit);
      await this.exclusive(() => this.dropLink(message));
      this.log.warn("S7 command pulse failed", { error: message });
      return failure("io_error", message);
    }
    // The command bit keeps its own pulse length; the done wait runs beside it.
    const done = this.waitForDone(bit.bit, this.clock());
    const held = await this.hold(this.merker.pulseMs);
    const cleared = await this.clearBit(bit);
    if (!cleared.ok) return failure("io_error", cleared.message);
    if (!held) return failure("offline", "PLC link stopped");
    const outcome = await done;
    if (outcome === "timeout") {
      const message = this.doneTimeoutMessage(bit.bit);
      this.log.warn("PLC did not acknowledge the command", { error: message });
      return failure("io_error", message);
    }
    return outcome === "stopped"
      ? failure("offline", "PLC link stopped")
      : { ok: true };
  }

  /** The done signal of a locker slot, when one is configured. */
  private doneEntry(slot: number): ExtraFeedbackEntry | null {
    return (
      this.extra.find((e) => e.kind === "done" && e.locker === slot + 1) ?? null
    );
  }

  private doneTimeoutMessage(slot: number): string {
    const entry = this.doneEntry(slot);
    const where = entry ? `${entry.key} ${entry.address}` : "done signal";
    return `PLC did not acknowledge the command: ${where} did not go active within ${this.doneTimeoutMs} ms`;
  }

  /**
   * Resolves "done" when the done signal of the slot goes active after the
   * command was sent (a change seen at or after `sentAt`), "timeout" after
   * doneTimeoutMs, "stopped" on stop(). With no done signal configured it
   * resolves "done" at once: today's behavior.
   */
  private waitForDone(slot: number, sentAt: number): Promise<DoneOutcome> {
    if (!this.extraSignals.some((s) => s.kind === "done")) {
      return Promise.resolve("done");
    }
    const check = (): boolean => {
      const entry = this.doneEntry(slot);
      return (
        entry?.active === true &&
        entry.changedAt !== null &&
        entry.changedAt >= sentAt
      );
    };
    return new Promise((resolve) => {
      const finish = (outcome: DoneOutcome): void => {
        cancel();
        const next = new Set(this.doneWaiters);
        next.delete(waiter);
        this.doneWaiters = next;
        resolve(outcome);
      };
      const waiter: DoneWaiter = { check, finish };
      const cancel = this.schedule(() => finish("timeout"), this.doneTimeoutMs);
      this.doneWaiters = new Set(this.doneWaiters).add(waiter);
    });
  }

  /** Splits the extra bytes of this exchange and wakes unlocks waiting for done. */
  private takeExtraReading(
    bytes: ReadonlyMap<number, number | undefined>,
  ): void {
    if (this.extraSignals.length === 0) return;
    const now = this.clock();
    this.extraSince ??= now;
    const known = new Map<number, number>();
    for (const [byte, value] of bytes) {
      if (value !== undefined) known.set(byte, value);
    }
    this.extra = applyReading(this.extraSignals, this.extra, known, now);
    for (const waiter of this.doneWaiters) {
      if (waiter.check()) waiter.finish("done");
    }
  }

  /** Why the heartbeat says the CPU is not running, or null. */
  private heartbeatProblem(): string | null {
    const beat = this.extra.find((e) => e.kind === "heartbeat");
    if (!beat || this.extraSince === null) return null;
    const quiet = this.clock() - (beat.changedAt ?? this.extraSince);
    if (quiet < this.heartbeatTimeoutMs) return null;
    return `CPU not running / no heartbeat: ${beat.key} ${beat.address} has not changed for ${Math.round(quiet / 1000)} s (limit ${Math.round(this.heartbeatTimeoutMs / 1000)} s)`;
  }

  /** Writes 0 to a command bit, retrying; the loud failure is returned. */
  private async clearBit(
    bit: MerkerBit,
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    const label = merkerLabel(bit);
    let reason = "";
    for (let attempt = 1; attempt <= CLEAR_ATTEMPTS; attempt++) {
      try {
        await this.exclusive(async () => {
          await this.connectLocked();
          await this.link.writeMerkerBits([{ ...bit, value: false }]);
        });
        const next = new Map(this.dirty);
        next.delete(label);
        this.dirty = next;
        return { ok: true };
      } catch (error) {
        reason = describeError(error);
        await this.exclusive(() => this.dropLink(reason));
        this.log.warn("clearing a command bit failed", {
          bit: label,
          attempt,
          error: reason,
        });
        if (attempt < CLEAR_ATTEMPTS) await this.hold(CLEAR_RETRY_MS);
      }
    }
    const message = `command bit ${label} could NOT be cleared after ${CLEAR_ATTEMPTS} attempts (${reason}); it may be stuck at 1 in the PLC and is retried on every exchange`;
    this.markDirty(label, bit);
    this.lastError = { message, at: this.clock() };
    this.logError(message, { bit: label });
    return { ok: false, message };
  }

  private markDirty(label: string, bit: MerkerBit): void {
    this.dirty = new Map(this.dirty).set(label, bit);
  }

  private logError(
    message: string,
    context?: Readonly<Record<string, unknown>>,
  ): void {
    if (this.log.error) this.log.error(message, context);
    else this.log.warn(message, context);
  }

  private stuckBitOf(slot: number): string | null {
    for (const [label, bit] of this.dirty) {
      if (bit.bit === slot) return label;
    }
    return null;
  }

  /** Waits `ms`; false when stop() cut it short. */
  private hold(ms: number): Promise<boolean> {
    if (this.stopping) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const sleep: Sleep = { wake: () => finish(false) };
      const cancel = this.schedule(() => finish(true), ms);
      const finish = (held: boolean): void => {
        cancel();
        const next = new Set(this.sleeps);
        next.delete(sleep);
        this.sleeps = next;
        resolve(held);
      };
      this.sleeps = new Set(this.sleeps).add(sleep);
    });
  }

  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = this.tail.then(job, job);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private offlineReason(): string | null {
    if (this.down) return this.down;
    const last = this.exchangedAt;
    if (last === null) return "no exchange with the PLC yet";
    if (this.clock() - last >= this.onlineMs) {
      return `no successful exchange with the PLC within ${this.onlineMs} ms`;
    }
    return this.heartbeatProblem();
  }

  private doorOf(slot: number): DoorState {
    const stable = this.doorDebounce.stable()[slot];
    if (this.door === null || stable === null || stable === undefined) {
      return "unknown";
    }
    return stable ? "open" : "closed";
  }

  private async loop(): Promise<void> {
    this.cancelNext = null;
    if (!this.running) return;
    this.inFlight = this.exchange();
    const delay = await this.inFlight;
    this.inFlight = null;
    if (this.running) {
      this.cancelNext = this.schedule(() => void this.loop(), delay);
    }
  }
}

function definedMerkerFields(options: Partial<MerkerMap>): Partial<MerkerMap> {
  const {
    storeByte,
    takeByte,
    doorByte,
    occupiedByte,
    pulseMs,
    doorDebounceMs,
    doorOpenLevel,
  } = options;
  return {
    ...(storeByte !== undefined ? { storeByte } : {}),
    ...(takeByte !== undefined ? { takeByte } : {}),
    ...(doorByte !== undefined ? { doorByte } : {}),
    ...(occupiedByte !== undefined ? { occupiedByte } : {}),
    ...(pulseMs !== undefined ? { pulseMs } : {}),
    ...(doorDebounceMs !== undefined ? { doorDebounceMs } : {}),
    ...(doorOpenLevel !== undefined ? { doorOpenLevel } : {}),
  };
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

/** The locker's coil column is its slot (bit) 0..5. */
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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
