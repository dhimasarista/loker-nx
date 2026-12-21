import type { LockerId } from "@loker/contracts";
import {
  assertUnique,
  failure,
  type DoorState,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "./types.js";

export type SimulatedDriverOptions = {
  readonly lockerIds: readonly LockerId[];
  /** Delay before every answer, like a real PLC round trip. Default 0. */
  readonly latencyMs?: number;
  /** Chance (0..1) that an unlock fails with io_error. Default 0. */
  readonly failureRate?: number;
  /** Injected for deterministic tests. Default Math.random. */
  readonly random?: () => number;
  /** Injected for deterministic tests. Default setTimeout. */
  readonly delay?: (ms: number) => Promise<void>;
};

type SimLocker = { readonly door: DoorState; readonly stuck: boolean };

const realDelay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** In-memory stand-in for the PLC, used until the real register map exists. */
export class SimulatedDriver implements LockerDriver {
  private lockers: ReadonlyMap<LockerId, SimLocker>;
  private offline = false;
  private readonly latencyMs: number;
  private readonly failureRate: number;
  private readonly random: () => number;
  private readonly delay: (ms: number) => Promise<void>;

  constructor(options: SimulatedDriverOptions) {
    validate(options);
    this.latencyMs = options.latencyMs ?? 0;
    this.failureRate = options.failureRate ?? 0;
    this.random = options.random ?? Math.random;
    this.delay = options.delay ?? realDelay;
    this.lockers = new Map(
      options.lockerIds.map((id) => [id, { door: "closed", stuck: false }]),
    );
  }

  /**
   * Opens the door whatever the intent is: the simulator has no latch, so the
   * deadline and intent that LockerDriver.unlock accepts change nothing here.
   */
  async unlock(lockerId: LockerId): Promise<UnlockResult> {
    await this.delay(this.latencyMs);
    if (this.offline) return failure("offline", "simulated PLC is offline");
    const locker = this.lockers.get(lockerId);
    if (!locker) return failure("unknown_locker", `unknown locker ${lockerId}`);
    if (this.random() < this.failureRate) {
      return failure("io_error", "simulated write failure");
    }
    if (locker.stuck) {
      return failure("door_stuck", `door ${lockerId} did not open`);
    }
    this.update(lockerId, { door: "open" });
    return { ok: true };
  }

  async readState(): Promise<ReadStateResult> {
    await this.delay(this.latencyMs);
    if (this.offline) return failure("offline", "simulated PLC is offline");
    const states = [...this.lockers].map(([lockerId, l]) => ({
      lockerId,
      door: l.door,
    }));
    return { ok: true, states };
  }

  /** The user shuts the door by hand. */
  closeDoor(lockerId: LockerId): void {
    this.update(lockerId, { door: "closed" });
  }

  setStuck(lockerId: LockerId, stuck: boolean): void {
    this.update(lockerId, { stuck });
  }

  setOffline(offline: boolean): void {
    this.offline = offline;
  }

  private update(lockerId: LockerId, patch: Partial<SimLocker>): void {
    const current = this.lockers.get(lockerId);
    if (!current) throw new RangeError(`unknown locker ${lockerId}`);
    this.lockers = new Map(this.lockers).set(lockerId, {
      ...current,
      ...patch,
    });
  }
}

function validate(options: SimulatedDriverOptions): void {
  if (options.lockerIds.length === 0) {
    throw new RangeError("lockerIds needs at least one locker");
  }
  assertUnique(options.lockerIds, "locker id");
  const rate = options.failureRate ?? 0;
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new RangeError(`failureRate must be within 0..1, got ${rate}`);
  }
  const latency = options.latencyMs ?? 0;
  if (!Number.isFinite(latency) || latency < 0) {
    throw new RangeError(
      `latencyMs must be a finite number >= 0, got ${latency}`,
    );
  }
}
