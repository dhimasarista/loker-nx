import type { LockerDriver, MappedLocker } from "@loker/drivers";

/**
 * Slot-level access to the PLC for the admin Sistem page's I/O tools:
 * request an open of a register slot, read DOOR_OPEN of a range of slots,
 * whether or not the slot's locker is busy.
 */
export interface RawIo {
  /** Raises OPEN_REQ of a slot (s7) or opens the slot's locker (simulator). */
  requestOpen(slot: number): Promise<void>;
  /** Pulses the take bit of a slot (clears the PLC's lamp, also moves the solenoid). */
  requestTake(slot: number): Promise<void>;
  /** DOOR_OPEN of slots `slot`..`slot + count - 1`. */
  readDoorBits(slot: number, count: number): Promise<boolean[]>;
  /** Occupied (lamp) bits of slots `slot`..`slot + count - 1`. */
  readLampBits(slot: number, count: number): Promise<boolean[]>;
}

/**
 * Raw view over the simulator so commissioning can be rehearsed in the demo:
 * a mapped slot (the coil column) unlocks its locker and shows its door,
 * every other slot opens nothing and reads false.
 */
export class SimulatedRawIo implements RawIo {
  /**
   * `lamps` is the simulated lamp state (slot numbers that are lit); pass one
   * shared set so it survives the short-lived instances the manager creates.
   */
  constructor(
    private readonly driver: LockerDriver | null,
    private readonly lockers: readonly MappedLocker[],
    private readonly lamps: Set<number> = new Set(),
  ) {}

  async requestOpen(slot: number): Promise<void> {
    await this.pulse(slot, "open");
  }

  async requestTake(slot: number): Promise<void> {
    await this.pulse(slot, "take");
  }

  async readLampBits(slot: number, count: number): Promise<boolean[]> {
    return Array.from({ length: count }, (_, i) => this.lamps.has(slot + i));
  }

  /** Same lamp rule as the sample PLC program: store lights, take clears. */
  private async pulse(slot: number, intent: "open" | "take"): Promise<void> {
    if (!this.driver) return;
    const locker = this.lockers.find((l) => l.address.coil === slot);
    if (!locker) return;
    const result = await this.driver.unlock(locker.id, undefined, intent);
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
    if (intent === "take") this.lamps.delete(slot);
    else this.lamps.add(slot);
  }

  async readDoorBits(slot: number, count: number): Promise<boolean[]> {
    const open = new Set<number>();
    if (this.driver) {
      const state = await this.driver.readState();
      if (!state.ok) throw new Error(`${state.code}: ${state.message}`);
      const slotOf = new Map(this.lockers.map((l) => [l.id, l.address.coil]));
      for (const s of state.states) {
        const at = slotOf.get(s.lockerId);
        if (s.door === "open" && at !== undefined) open.add(at);
      }
    }
    return Array.from({ length: count }, (_, i) => open.has(slot + i));
  }
}
