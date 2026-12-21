import {
  SimulatedDriver,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "@loker/drivers";
import { realScheduler, type Scheduler } from "./scheduler.js";

export type AutoCloseSimulatorOptions = {
  readonly lockerIds: readonly string[];
  /** 0 keeps doors open until closeDoor is called. */
  readonly autoCloseMs: number;
  readonly schedule?: Scheduler;
};

/**
 * SimulatedDriver plus a hand that shuts each door a few seconds after it
 * opens, so the demo shows open then closed without a PLC.
 */
export class AutoCloseSimulator implements LockerDriver {
  readonly simulator: SimulatedDriver;
  private readonly autoCloseMs: number;
  private readonly schedule: Scheduler;
  private readonly pending = new Map<string, () => void>();

  constructor(options: AutoCloseSimulatorOptions) {
    this.simulator = new SimulatedDriver({ lockerIds: options.lockerIds });
    this.autoCloseMs = options.autoCloseMs;
    this.schedule = options.schedule ?? realScheduler;
  }

  /** Same signature as LockerDriver.unlock; the simulator ignores the intent. */
  async unlock(lockerId: string): Promise<UnlockResult> {
    const result = await this.simulator.unlock(lockerId);
    if (result.ok && this.autoCloseMs > 0) {
      this.pending.get(lockerId)?.();
      const cancel = this.schedule(() => {
        this.pending.delete(lockerId);
        this.simulator.closeDoor(lockerId);
      }, this.autoCloseMs);
      this.pending.set(lockerId, cancel);
    }
    return result;
  }

  readState(): Promise<ReadStateResult> {
    return this.simulator.readState();
  }

  /** Cancels pending auto-closes; called when the driver is replaced. */
  dispose(): void {
    for (const cancel of this.pending.values()) cancel();
    this.pending.clear();
  }
}
